namespace ScumWarden.Server.Services;

/// <summary>
/// Describes which runtime lane a command should use.  The catalog is
/// intentionally descriptive: it never manufactures a player target and it
/// never treats transport acknowledgement as gameplay proof.
/// </summary>
public sealed record CommandTransportCapability(
    string Key,
    string Lane,
    string PlayerRequirement,
    bool ZeroPlayerCandidate,
    string Confidence,
    string Notes,
    IReadOnlyList<string> Commands);

public static class CommandTransportCatalog
{
    private static readonly CommandTransportCapability WorldContext = new(
        "world_context",
        "ue4ss-world-context",
        "none",
        true,
        "high-static",
        "Uses GameMode/MiscStatics or another server-world context; a real P:0 smoke test is still required before claiming gameplay confirmation.",
        new[]
        {
            "announce", "broadcast", "chat", "chat_broadcast", "kill_feed_broadcast", "msg", "hud",
            "destroyzombies", "destroyanimals", "scheduleworldevent", "schedulecargodrop", "prewarm_items"
        });

    private static readonly CommandTransportCapability PlayerRpc = new(
        "player_rpc",
        "ue4ss-player-rpc",
        "required",
        false,
        "high",
        "Requires an exact live SteamID/runtimeKey/Pawn/RpcChannel tuple.",
        new[]
        {
            "cmd", "kick", "ban", "kill", "revive", "teleport", "getpos", "msgto", "sendto",
            "chat_target", "spawn_vehicle", "spawn_actor", "inventory", "clear_inventory", "delete_inventory_item",
            "destroy_inventory_entities", "deliver_items_batch", "equip_item", "change_money", "set_fame",
            "change_fame", "set_attributes", "set_skill", "apply_character_pack", "zombie_transform",
            "player_plugin_command", "private_message"
        });

    private static readonly CommandTransportCapability ServerRcon = new(
        "server_rcon",
        "server-rcon",
        "conditional",
        true,
        "medium",
        "A server command channel can accept server-scoped commands without a player, but command semantics still belong to SCUM/Warden and need readback where available.",
        new[] { "rcon", "command", "server_command", "list_players", "list_vehicles", "status" });

    private static readonly CommandTransportCapability FileAsync = new(
        "file_async",
        "file-async",
        "conditional",
        true,
        "high",
        "Durable queue/scheduler lane for work that must not block the GameThread; templates containing {player} remain player-bound.",
        new[] { "scheduled_events_run", "queue_status", "cleanup_rentals", "wargm_sync", "gamestores_sync" });

    private static readonly CommandTransportCapability Conditional = new(
        "conditional",
        "capability-aware",
        "conditional",
        true,
        "medium",
        "The command has both player and coordinate/world forms; the payload must select the form explicitly.",
        new[] { "give", "spawnitem", "spawn_item", "destroyvehicle", "destroy_vehicle_ref", "destroyentity" });

    private static readonly CommandTransportCapability Unknown = new(
        "unknown",
        "capability-aware",
        "unknown",
        false,
        "low",
        "No safe capability classification is known; do not synthesize a player or retry through another gameplay transport after an uncertain receipt.",
        Array.Empty<string>());

    private static readonly IReadOnlyList<CommandTransportCapability> AllCapabilities =
        new[] { WorldContext, PlayerRpc, ServerRcon, FileAsync, Conditional, Unknown };

    public static IReadOnlyList<CommandTransportCapability> All => AllCapabilities;

    public static CommandTransportCapability Classify(string? command)
    {
        var verb = NormalizeVerb(command);
        if (verb.Length == 0)
        {
            return Unknown;
        }

        if (verb is "give" or "spawnitem" or "spawn_item" or "destroyvehicle" or "destroy_vehicle_ref" or "destroyentity")
        {
            return Conditional;
        }

        if (WorldContext.Commands.Contains(verb, StringComparer.OrdinalIgnoreCase))
        {
            return WorldContext;
        }

        if (PlayerRpc.Commands.Contains(verb, StringComparer.OrdinalIgnoreCase))
        {
            return PlayerRpc;
        }

        if (ServerRcon.Commands.Contains(verb, StringComparer.OrdinalIgnoreCase))
        {
            return ServerRcon;
        }

        if (FileAsync.Commands.Contains(verb, StringComparer.OrdinalIgnoreCase))
        {
            return FileAsync;
        }

        return Unknown;
    }

    public static object Snapshot() => new
    {
        schema = "scum-nedjin-command-transport-capabilities-v1",
        generatedUtc = DateTimeOffset.UtcNow,
        lanes = AllCapabilities
    };

    public static string NormalizeVerb(string? command)
    {
        var text = (command ?? string.Empty).Trim();
        if (text.StartsWith('#'))
        {
            text = text[1..].TrimStart();
        }

        var end = text.IndexOfAny(new[] { ' ', '\t', '\r', '\n' });
        return (end >= 0 ? text[..end] : text).Trim().ToLowerInvariant();
    }
}
