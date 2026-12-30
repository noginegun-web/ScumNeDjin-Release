namespace ScumWarden.Server.Services;

public enum ServerCommandOutcome
{
    NotDispatched,
    Confirmed,
    RemoteRejected,
    Uncertain
}

public static class ServerCommandOutcomeClassifier
{
    private static readonly string[] RemoteFailureNeedles =
    {
        "not authorized",
        "not authorised",
        "unauthorized",
        "unauthorised",
        "unknown command",
        "not recognized",
        "unrecognized command",
        "command failed",
        "cannot spawn",
        "can't spawn",
        "could not spawn",
        "failed to spawn",
        "cannot schedule",
        "can't schedule",
        "could not schedule",
        "failed to schedule",
        "cannot execute",
        "can't execute",
        "could not execute",
        "unable to",
        "not allowed",
        "no permission",
        "permission denied",
        "insufficient permission",
        "cooldown",
        "cool down",
        "on cooldown",
        "invalid location",
        "invalid target",
        "invalid argument",
        "invalid command",
        "fatal error"
    };

    public static ServerCommandOutcome Classify(bool markerSeen, string? response) =>
        !markerSeen
            ? ServerCommandOutcome.Uncertain
            : LooksLikeRemoteFailure(response)
                ? ServerCommandOutcome.RemoteRejected
                : ServerCommandOutcome.Confirmed;

    public static bool LooksLikeRemoteFailure(string? response)
    {
        if (string.IsNullOrWhiteSpace(response))
        {
            return false;
        }

        var text = response.ToLowerInvariant();
        return RemoteFailureNeedles.Any(needle => text.Contains(needle, StringComparison.Ordinal));
    }

    public static string ToWireValue(ServerCommandOutcome outcome) => outcome switch
    {
        ServerCommandOutcome.Confirmed => "confirmed",
        ServerCommandOutcome.RemoteRejected => "remote_rejected",
        ServerCommandOutcome.Uncertain => "uncertain",
        _ => "not_dispatched"
    };
}
