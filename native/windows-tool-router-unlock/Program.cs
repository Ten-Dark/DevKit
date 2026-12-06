using System.Buffers.Binary;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal static class Program
{
    private const int MaxPasswordBytes = 4_096;
    private const int TimeoutMilliseconds = 15_000;
    private const string PipeNamespacePrefix = @"\\.\pipe\";
    private const string PipePrefix = PipeNamespacePrefix + "devkit-mcpworkers-tool-router-unlock-";
    private static readonly byte[] Handshake = Encoding.ASCII.GetBytes("DTRU1\n");

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetNamedPipeClientProcessId(
        SafePipeHandle pipe,
        out uint clientProcessId);

    public static async Task<int> Main(string[] args)
    {
        byte[]? password = null;
        try
        {
            if (args.Length != 2) return Fail("ARGS");

            var pipeName = args[0];
            if (!IsValidPipeName(pipeName)) return Fail("PIPE");

            if (!int.TryParse(args[1], out var expectedClientPid) || expectedClientPid <= 0)
                return Fail("PID");

            using var timeout = new CancellationTokenSource(TimeoutMilliseconds);
            await using var pipe = new NamedPipeServerStream(
                pipeName[PipeNamespacePrefix.Length..],
                PipeDirection.InOut,
                maxNumberOfServerInstances: 1,
                PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly,
                inBufferSize: 4_100,
                outBufferSize: 4_100);

            Console.Out.WriteLine("READY");
            Console.Out.Flush();

            try
            {
                password = await ReadPasswordFrameAsync(Console.OpenStandardInput(), timeout.Token);
            }
            catch (OperationCanceledException)
            {
                return Fail("PASSWORD_TIMEOUT");
            }

            try
            {
                await pipe.WaitForConnectionAsync(timeout.Token);
            }
            catch (OperationCanceledException)
            {
                return Fail("PIPE_TIMEOUT");
            }

            if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var actualClientPid)
                || actualClientPid != (uint)expectedClientPid)
                return Fail("PID_MISMATCH");

            var handshake = new byte[Handshake.Length];
            await ReadExactlyAsync(pipe, handshake, timeout.Token);
            if (!CryptographicOperations.FixedTimeEquals(handshake, Handshake))
                return Fail("HANDSHAKE");

            var length = new byte[sizeof(int)];
            BinaryPrimitives.WriteInt32LittleEndian(length, password.Length);
            await pipe.WriteAsync(length, timeout.Token);
            await pipe.WriteAsync(password, timeout.Token);
            await pipe.FlushAsync(timeout.Token);

            Console.Out.WriteLine("DONE");
            Console.Out.Flush();
            return 0;
        }
        catch (OperationCanceledException)
        {
            return Fail("TIMEOUT");
        }
        catch
        {
            return Fail("FAILED");
        }
        finally
        {
            if (password is not null) CryptographicOperations.ZeroMemory(password);
        }
    }

    private static bool IsValidPipeName(string value)
    {

        return value.StartsWith(PipePrefix, StringComparison.OrdinalIgnoreCase)
            && Guid.TryParseExact(value[PipePrefix.Length..], "N", out _);
    }

    private static async Task<byte[]> ReadPasswordFrameAsync(Stream input, CancellationToken cancellationToken)
    {
        var lengthBytes = new byte[sizeof(int)];
        await ReadExactlyAsync(input, lengthBytes, cancellationToken);
        var length = BinaryPrimitives.ReadInt32LittleEndian(lengthBytes);
        if (length is < 1 or > MaxPasswordBytes) throw new InvalidDataException();

        var password = new byte[length];
        try
        {
        await ReadExactlyAsync(input, password, cancellationToken);
        if (password.Any(value => value is 0 or 10 or 13))
        {
            CryptographicOperations.ZeroMemory(password);
            throw new InvalidDataException();
        }
        return password;
        }
        catch
        {
            CryptographicOperations.ZeroMemory(password);
            throw;
        }
    }

    private static async Task ReadExactlyAsync(Stream stream, byte[] buffer, CancellationToken cancellationToken)
    {
        var offset = 0;
        while (offset < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(offset), cancellationToken);
            if (read == 0) throw new EndOfStreamException();
            offset += read;
        }
    }

    private static int Fail(string code)
    {
        Console.Out.WriteLine("ERROR:" + code);
        Console.Out.Flush();
        return 1;
    }
}
