using System.Collections.Concurrent;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

internal static partial class Program
{
    private const int MaxFrameBytes = 16 * 1024;
    private const int MaxSecretBytes = 8 * 1024;
    private const int MaxConcurrentConnections = 8;
    private static readonly ConcurrentDictionary<string, TaskCompletionSource<BrokerResponse>> Pending = new();
    private static readonly SemaphoreSlim Slots = new(MaxConcurrentConnections, MaxConcurrentConnections);
    private static readonly object OutputLock = new();
    [JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, PropertyNameCaseInsensitive = true)]
    [JsonSerializable(typeof(BrokerInit))]
    [JsonSerializable(typeof(BrokerRequest))]
    [JsonSerializable(typeof(BrokerRequestMessage))]
    [JsonSerializable(typeof(BrokerResponse))]
    private partial class BrokerJsonContext : JsonSerializerContext { }
    private static string _capability = string.Empty;
    private static uint _managerPid;

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetNamedPipeClientProcessId(IntPtr pipe, out uint clientProcessId);

    private sealed record BrokerInit(string? Type, string? Capability);

    private sealed record BrokerRequest(
        string? Type,
        string? RequestId,
        string? Capability,
        uint Pid,
        string? WorkerId,
        string? CredentialId,
        string? Reference);

    private sealed record BrokerRequestMessage(
        string Type,
        string RequestId,
        uint ClientPid,
        string WorkerId,
        string CredentialId,
        string Reference);

    private sealed record BrokerResponse(
        string? RequestId,
        bool Ok,
        string? Secret,
        string? Error);

    public static async Task<int> Main(string[] args)
    {
        if (!OperatingSystem.IsWindows() || args.Length != 2)
        {
            Console.Error.WriteLine("Credential broker requires Windows and two startup arguments.");

            return 2;
        }

        var pipeName = args[0];
        if (!uint.TryParse(args[1], out _managerPid) || _managerPid == 0
            || !IsValidPipeName(pipeName))
        {
            Console.Error.WriteLine("Credential broker startup configuration is invalid.");
            return 2;
        }

        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        var initLine = await ReadBoundedLineAsync(Console.In, MaxFrameBytes);
        BrokerInit? init;
        try
        {
            init = initLine is null ? null : JsonSerializer.Deserialize(initLine, BrokerJsonContext.Default.BrokerInit);
        }
        catch
        {
            return 2;
        }
        if (init?.Type != "init" || !IsHexCapability(init.Capability ?? string.Empty)) return 2;
        _capability = init.Capability!;
        _ = Task.Run(ReadResponsesAsync);
        try
        {
            await Slots.WaitAsync();
            var nextPipe = CreateServer(pipeName);
            WriteOutput("READY");
            while (true)
            {
                await nextPipe.WaitForConnectionAsync();
                _ = HandleConnectionAsync(nextPipe);
                await Slots.WaitAsync();
                nextPipe = CreateServer(pipeName);
            }
        }
        catch
        {
            return 1;
        }
    }

    private static NamedPipeServerStream CreateServer(string pipeName) => new(
        pipeName,
        PipeDirection.InOut,
        MaxConcurrentConnections,
        PipeTransmissionMode.Byte,
        PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly,
        MaxFrameBytes,
        MaxFrameBytes);

    private static bool IsValidPipeName(string value) =>
        value.Length is > 0 and <= 200
        && value.StartsWith("devkit-mcpworkers-secrets-", StringComparison.Ordinal)
        && value.All(character => char.IsAsciiLetterOrDigit(character) || character == '-');

    private static bool IsHexCapability(string value) =>
        value.Length == 64 && value.All(char.IsAsciiHexDigit);

    private static async Task HandleConnectionAsync(NamedPipeServerStream pipe)
    {
        try
        {
            using (pipe)
            {
                pipe.ReadMode = PipeTransmissionMode.Byte;
                if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle.DangerousGetHandle(), out var actualPid)
                    || actualPid != _managerPid)
                {
                    await WritePipeResponseAsync(pipe, new BrokerResponse(null, false, null, "The Manager process is not authorized to request this credential."));
                    return;
                }

                using var reader = new StreamReader(pipe, new UTF8Encoding(false, true), false, 4096, leaveOpen: true);
                var readTask = ReadBoundedLineAsync(reader, MaxFrameBytes);
                if (await Task.WhenAny(readTask, Task.Delay(TimeSpan.FromSeconds(10))) != readTask) return;
                var line = await readTask;
                if (line is null) return;

                BrokerRequest? request;
                try
                {
                    request = JsonSerializer.Deserialize(line, BrokerJsonContext.Default.BrokerRequest);
                }
                catch
                {
                    await WritePipeResponseAsync(pipe, new BrokerResponse(null, false, null, "Credential request is invalid."));
                    return;
                }

                if (request is null || request.Type != "resolve"
                    || !Guid.TryParse(request.RequestId, out _)
                    || request.Pid != actualPid
                    || request.Pid != _managerPid
                    || !FixedEquals(_capability, request.Capability)
                    || !IsIdentifier(request.WorkerId, 64)
                    || !IsIdentifier(request.CredentialId, 96)
                    || !IsSafeReference(request.Reference))
                {
                    await WritePipeResponseAsync(pipe, new BrokerResponse(request?.RequestId, false, null, "The Manager process is not authorized to request this credential."));
                    return;
                }

                var requestId = request.RequestId!;
                var completion = new TaskCompletionSource<BrokerResponse>(TaskCreationOptions.RunContinuationsAsynchronously);
                if (!Pending.TryAdd(requestId, completion))
                {
                    await WritePipeResponseAsync(pipe, new BrokerResponse(requestId, false, null, "Credential request identifier was already used."));
                    return;
                }

                try
                {
                    WriteOutput(JsonSerializer.Serialize(new BrokerRequestMessage(
                        "request",
                        requestId,
                        actualPid,
                        request.WorkerId!,
                        request.CredentialId!,
                        request.Reference!), BrokerJsonContext.Default.BrokerRequestMessage));

                    var completed = await Task.WhenAny(completion.Task, Task.Delay(TimeSpan.FromSeconds(120)));
                    if (completed != completion.Task)
                    {
                        await WritePipeResponseAsync(pipe, new BrokerResponse(requestId, false, null, "DevKit credential resolution timed out."));
                        return;
                    }

                    var response = await completion.Task;
                    if (response.RequestId != requestId || (response.Ok &&
                        (string.IsNullOrEmpty(response.Secret)
                         || Encoding.UTF8.GetByteCount(response.Secret) > MaxSecretBytes
                         || response.Secret.Contains('\0'))))
                    {
                        await WritePipeResponseAsync(pipe, new BrokerResponse(requestId, false, null, "DevKit returned an invalid credential response."));
                        return;
                    }

                    await WritePipeResponseAsync(pipe, response);
                }
                finally
                {
                    Pending.TryRemove(requestId, out _);
                }
            }
        }
        catch
        {
            // A disconnected Manager request fails closed. Never log request or secret content.
        }
        finally
        {
            Slots.Release();
        }
    }

    private static async Task ReadResponsesAsync()
    {
        while (true)
        {
            var line = await ReadBoundedLineAsync(Console.In, MaxFrameBytes);
            if (line is null) return;
            try
            {
                var response = JsonSerializer.Deserialize(line, BrokerJsonContext.Default.BrokerResponse);
                if (response?.RequestId is null || !Pending.TryGetValue(response.RequestId, out var completion))
                    continue;
                completion.TrySetResult(response);
            }
            catch
            {
                // Invalid host responses are ignored; the matching request times out and fails closed.
            }
        }
    }

    private static async Task<string?> ReadBoundedLineAsync(TextReader reader, int maxBytes)
    {
        var builder = new StringBuilder();
        var buffer = new char[1];
        var byteCount = 0;
        while (true)
        {
            var read = await reader.ReadAsync(buffer.AsMemory(0, 1));
            if (read == 0) return builder.Length == 0 ? null : builder.ToString();
            if (buffer[0] == '\n') return builder.ToString().TrimEnd('\r');
            builder.Append(buffer[0]);
            byteCount += Encoding.UTF8.GetByteCount(buffer, 0, read);
            if (byteCount > maxBytes)
                throw new InvalidDataException("Credential broker frame exceeds the supported size.");
        }
    }

    private static bool IsIdentifier(string? value, int maxLength)
    {
        if (string.IsNullOrEmpty(value) || value.Length > maxLength) return false;
        return value.Split('-').All(part => part.Length > 0 && part.All(char.IsAsciiLetterOrDigit));
    }

    private static bool IsSafeReference(string? value) =>
        !string.IsNullOrWhiteSpace(value) && value.Length <= 512
        && !value.Contains('\r') && !value.Contains('\n') && !value.Contains('\0');

    private static bool FixedEquals(string expected, string? actual)
    {
        if (actual is null) return false;
        var left = Encoding.UTF8.GetBytes(expected);
        var right = Encoding.UTF8.GetBytes(actual);
        return left.Length == right.Length && CryptographicOperations.FixedTimeEquals(left, right);
    }

    private static async Task WritePipeResponseAsync(NamedPipeServerStream pipe, BrokerResponse response)
    {
        var payload = JsonSerializer.Serialize(response, BrokerJsonContext.Default.BrokerResponse) + "\n";
        if (Encoding.UTF8.GetByteCount(payload) > MaxFrameBytes) return;
        var bytes = Encoding.UTF8.GetBytes(payload);
        await pipe.WriteAsync(bytes);
        await pipe.FlushAsync();
    }

    private static void WriteOutput(string value)
    {
        lock (OutputLock)
        {
            Console.Out.WriteLine(value);
            Console.Out.Flush();
        }
    }
}
