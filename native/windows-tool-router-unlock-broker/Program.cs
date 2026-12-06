using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

internal static partial class Program
{
    private const int MaxFrameBytes = 8 * 1024;
    private const int MaxPasswordBytes = 4 * 1024;
    private const long MaxCapabilityTtlMs = 30_000;
    private static string _capability = string.Empty;
    private static long _capabilityExpiresAtUnixMs;
    private static uint _routerPid;

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetNamedPipeClientProcessId(IntPtr pipe, out uint clientProcessId);

    private sealed record InitMessage(string? Type, string? Capability, long? ExpiresAtUnixMs);
    private sealed record UnlockRequest(
        string? Type,
        string? RequestId,
        string? Capability,
        uint Pid,
        string? WorkerId,
        string? CredentialId);
    private sealed record UnlockRequestMessage(
        string Type,
        string RequestId,
        uint ClientPid,
        string WorkerId,
        string CredentialId);
    private sealed record HostResponse(
        string? Type,
        string? RequestId,
        bool Ok,
        string? Password,
        string? Error);
    private sealed record PipeResponse(
        string? RequestId,
        bool Ok,
        string? Password,
        string? Error);

    [JsonSourceGenerationOptions(
        PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true)]
    [JsonSerializable(typeof(InitMessage))]
    [JsonSerializable(typeof(UnlockRequest))]
    [JsonSerializable(typeof(UnlockRequestMessage))]
    [JsonSerializable(typeof(HostResponse))]
    [JsonSerializable(typeof(PipeResponse))]
    private partial class BrokerJsonContext : JsonSerializerContext { }

    public static async Task<int> Main(string[] args)
    {
        if (!OperatingSystem.IsWindows() || args.Length != 2)
        {
            Console.Error.WriteLine("Tool Router unlock broker requires Windows and two startup arguments.");
            return 2;
        }

        var pipeName = args[0];
        if (!uint.TryParse(args[1], out _routerPid) || _routerPid == 0 || !IsValidPipeName(pipeName))
        {
            Console.Error.WriteLine("Tool Router unlock broker startup configuration is invalid.");
            return 2;
        }

        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        var initLine = await ReadBoundedLineAsync(Console.In, MaxFrameBytes);
        InitMessage? init;
        try
        {
            init = initLine is null
                ? null
                : JsonSerializer.Deserialize(initLine, BrokerJsonContext.Default.InitMessage);
        }
        catch
        {
            return 2;
        }

        var nowUnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (init?.Type != "init" || !IsHexCapability(init.Capability ?? string.Empty)
            || init.ExpiresAtUnixMs is null
            || init.ExpiresAtUnixMs <= nowUnixMs
            || init.ExpiresAtUnixMs > nowUnixMs + MaxCapabilityTtlMs) return 2;
        _capability = init.Capability!;
        _capabilityExpiresAtUnixMs = init.ExpiresAtUnixMs.Value;

        try
        {
            await using var pipe = new NamedPipeServerStream(
                pipeName,
                PipeDirection.InOut,
                1,
                PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly,
                MaxFrameBytes,
                MaxFrameBytes);

            WriteOutput("READY");
            using (var connectTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(15)))
            {
                await pipe.WaitForConnectionAsync(connectTimeout.Token);
            }

            if (IsCapabilityExpired())
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(null, false, null, "Unlock capability expired."));
                return 7;
            }

            if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle.DangerousGetHandle(), out var actualPid)
                || actualPid != _routerPid)
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(null, false, null, "Tool Router process is not authorized."));
                return 3;
            }

            using var reader = new StreamReader(pipe, new UTF8Encoding(false, true), false, 4096, leaveOpen: true);
            var requestTask = ReadBoundedLineAsync(reader, MaxFrameBytes);
            if (await Task.WhenAny(requestTask, Task.Delay(TimeSpan.FromSeconds(10))) != requestTask)
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(null, false, null, "Unlock request timed out."));
                return 4;
            }

            var requestLine = await requestTask;
            UnlockRequest? request;
            try
            {
                request = requestLine is null
                    ? null
                    : JsonSerializer.Deserialize(requestLine, BrokerJsonContext.Default.UnlockRequest);
            }
            catch
            {
                request = null;
            }

            if (IsCapabilityExpired())
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(request?.RequestId, false, null, "Unlock capability expired."));
                return 7;
            }

            if (request is null || request.Type != "unlock"
                || !Guid.TryParse(request.RequestId, out _)
                || request.Pid != actualPid
                || request.Pid != _routerPid
                || !FixedEquals(_capability, request.Capability)
                || request.WorkerId != "mcpworkers-manager"
                || request.CredentialId != "tool-router-manager-read")
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(request?.RequestId, false, null, "Unlock request is not authorized."));
                return 3;
            }

            WriteOutput(JsonSerializer.Serialize(new UnlockRequestMessage(
                "unlock-request",
                request.RequestId!,
                actualPid,
                request.WorkerId!,
                request.CredentialId!), BrokerJsonContext.Default.UnlockRequestMessage));

            var responseTask = ReadBoundedLineAsync(Console.In, MaxFrameBytes);
            if (await Task.WhenAny(responseTask, Task.Delay(TimeSpan.FromSeconds(120))) != responseTask)
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(request.RequestId, false, null, "Unlock handoff timed out."));
                return 5;
            }

            HostResponse? response;
            try
            {
                var responseLine = await responseTask;
                response = responseLine is null
                    ? null
                    : JsonSerializer.Deserialize(responseLine, BrokerJsonContext.Default.HostResponse);
            }
            catch
            {
                response = null;
            }

            var password = response?.Password;
            if (response?.Type != "unlock-response" || response.RequestId != request.RequestId || !response.Ok
                || string.IsNullOrEmpty(password)
                || Encoding.UTF8.GetByteCount(password) > MaxPasswordBytes
                || password.Contains('\r') || password.Contains('\n') || password.Contains('\0'))
            {
                await WritePipeResponseAsync(pipe, new PipeResponse(request.RequestId, false, null, "KeePassXC unlock was cancelled or unavailable."));
                return 6;
            }

            await WritePipeResponseAsync(pipe, new PipeResponse(request.RequestId, true, password, null));
            return 0;
        }
        catch
        {
            return 1;
        }
    }

    private static bool IsValidPipeName(string value) =>
        value.Length is > 0 and <= 200
        && value.StartsWith("devkit-mcpworkers-tool-router-unlock-", StringComparison.Ordinal)
        && value.All(character => char.IsAsciiLetterOrDigit(character) || character == '-');

    private static bool IsCapabilityExpired() =>
        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= _capabilityExpiresAtUnixMs;

    private static bool IsHexCapability(string value) =>
        value.Length == 64 && value.All(char.IsAsciiHexDigit);

    private static bool FixedEquals(string expected, string? actual)
    {
        if (actual is null) return false;
        var left = Encoding.UTF8.GetBytes(expected);
        var right = Encoding.UTF8.GetBytes(actual);
        return left.Length == right.Length && CryptographicOperations.FixedTimeEquals(left, right);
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
            if (byteCount > maxBytes) throw new InvalidDataException("Tool Router unlock frame exceeds the supported size.");
        }
    }

    private static async Task WritePipeResponseAsync(NamedPipeServerStream pipe, PipeResponse response)
    {
        var payload = JsonSerializer.Serialize(response, BrokerJsonContext.Default.PipeResponse) + "\n";
        if (Encoding.UTF8.GetByteCount(payload) > MaxFrameBytes) return;
        var bytes = Encoding.UTF8.GetBytes(payload);
        await pipe.WriteAsync(bytes);
        await pipe.FlushAsync();
    }

    private static void WriteOutput(string value)
    {
        Console.Out.WriteLine(value);
        Console.Out.Flush();
    }
}
