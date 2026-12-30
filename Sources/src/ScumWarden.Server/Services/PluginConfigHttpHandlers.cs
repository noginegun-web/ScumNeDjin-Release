using System.Text.Json;

namespace ScumWarden.Server.Services;

/// <summary>Shared HTTP status/envelope mapping for every module-config write alias.</summary>
public static class PluginConfigHttpHandlers
{
    public static IResult Read(string? name, string? key, string? strict, PluginConfigStore store)
    {
        var selected = string.IsNullOrWhiteSpace(name) ? key : name;
        try
        {
            if (string.IsNullOrWhiteSpace(selected)) throw StrictPluginConfigService.Failure(400, "invalid_key");
            if (!CommunityModules.InPanel(selected)) throw StrictPluginConfigService.Failure(404, "unknown_module");
            return Results.Json(ApiEnvelope.Ok(strict == "1" && !StrictPluginConfigService.IsProtectedLegacyKey(selected)
                ? (object)store.GetConfigStrict(selected) : store.GetConfigReadOnly(selected)), WardenJson.Options);
        }
        catch (PluginConfigException error) { return Error(error); }
    }

    public static async Task<IResult> Save(JsonElement request, PluginConfigStore store)
    {
        var legacyName = LegacyString(request, "name", "Name", "key", "Key");
        if (StrictPluginConfigService.IsProtectedLegacyKey(legacyName))
        {
            // This branch intentionally retains the previous protected route.
            try
            {
                var config = LegacyConfig(request);
                return Results.Json(ApiEnvelope.Ok(await store.SaveConfigAsync(new(legacyName, config))), WardenJson.Options);
            }
            catch (Exception error) { return Results.Json(ApiEnvelope.Fail(error.Message), WardenJson.Options); }
        }
        try
        {
            ValidateWrapper(request, "name", "key", "config", "expectedRevision");
            var name = RequiredString(request, "name", "key");
            if (!CommunityModules.InPanel(name)) throw StrictPluginConfigService.Failure(404, "unknown_module");
            var revision = OptionalRevision(request);
            var config = SingleField(request, "config");
            if (config is null || config.Value.ValueKind != JsonValueKind.Object)
                throw StrictPluginConfigService.Failure(400, "invalid_root");
            return Results.Json(ApiEnvelope.Ok(await store.SaveConfigAsync(new(name, config.Value, revision))), WardenJson.Options);
        }
        catch (PluginConfigException error) { return Error(error); }
        catch (Exception error) when (error is JsonException or InvalidOperationException or ArgumentException)
        { return Error(StrictPluginConfigService.Failure(400, "invalid_config")); }
    }

    public static async Task<IResult> Toggle(JsonElement request, PluginConfigStore store)
    {
        PluginStateRequest legacy;
        try { legacy = request.Deserialize<PluginStateRequest>(WardenJson.Options)!; }
        catch (JsonException) { return Error(StrictPluginConfigService.Failure(400, "invalid_request")); }
        if (legacy is null) return Error(StrictPluginConfigService.Failure(400, "invalid_request"));
        var legacyName = string.IsNullOrWhiteSpace(legacy.Name) ? legacy.Key : legacy.Name;
        if (StrictPluginConfigService.IsProtectedLegacyKey(legacyName))
        {
            return Results.Json(ApiEnvelope.Ok(await store.SetEnabledAsync(legacy)), WardenJson.Options);
        }
        try
        {
            ValidateWrapper(request, "name", "key", "enabled", "expectedRevision");
            var name = RequiredString(request, "name", "key");
            if (!CommunityModules.InPanel(name)) throw StrictPluginConfigService.Failure(404, "unknown_module");
            var revision = OptionalRevision(request);
            var enabled = SingleField(request, "enabled");
            if (enabled is null || enabled.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                throw StrictPluginConfigService.Failure(400, "invalid_enabled");
            return Results.Json(ApiEnvelope.Ok(await store.SetEnabledAsync(new(name, enabled.Value.GetBoolean(), ExpectedRevision: revision))), WardenJson.Options);
        }
        catch (PluginConfigException error) { return Error(error); }
        catch (Exception error) when (error is JsonException or InvalidOperationException or ArgumentException)
        { return Error(StrictPluginConfigService.Failure(400, "invalid_config")); }
    }

    public static async Task<IResult> Delete(string? name, string? key, PluginConfigStore store)
    {
        var selected = string.IsNullOrWhiteSpace(name) ? key : name;
        if (StrictPluginConfigService.IsProtectedLegacyKey(selected))
            return Results.Json(ApiEnvelope.Ok(await store.DeleteConfigAsync(selected!)), WardenJson.Options);
        return Error(StrictPluginConfigService.Failure(string.IsNullOrWhiteSpace(selected) ? 400 : 409,
            string.IsNullOrWhiteSpace(selected) ? "invalid_key" : "recovery_required"));
    }

    public static IResult Error(PluginConfigException error) => Results.Json(
        new ApiEnvelope(false, new { code = error.Code }, error.Message), WardenJson.Options, statusCode: error.StatusCode);

    private static void ValidateWrapper(JsonElement request, params string[] allowed)
    {
        if (request.ValueKind != JsonValueKind.Object) throw StrictPluginConfigService.Failure(400, "invalid_request");
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var property in request.EnumerateObject())
            if (!allowed.Contains(property.Name, StringComparer.OrdinalIgnoreCase) || !seen.Add(property.Name))
                throw StrictPluginConfigService.Failure(400, "invalid_request");
    }

    private static JsonElement? SingleField(JsonElement request, params string[] aliases)
    {
        if (request.ValueKind != JsonValueKind.Object) throw StrictPluginConfigService.Failure(400, "invalid_request");
        var matches = request.EnumerateObject().Where(p => aliases.Any(alias => p.Name.Equals(alias, StringComparison.OrdinalIgnoreCase))).ToArray();
        if (matches.Length > 1) throw StrictPluginConfigService.Failure(400, "ambiguous_field");
        return matches.Length == 0 ? null : matches[0].Value;
    }

    private static string RequiredString(JsonElement request, params string[] aliases)
    {
        var value = SingleField(request, aliases);
        if (value is null || value.Value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.Value.GetString()))
            throw StrictPluginConfigService.Failure(400, "invalid_request");
        return value.Value.GetString()!;
    }

    private static string OptionalRevision(JsonElement request)
    {
        var value = SingleField(request, "expectedRevision");
        if (value is null || value.Value.ValueKind == JsonValueKind.Null)
            throw StrictPluginConfigService.Failure(428, "revision_required");
        if (value.Value.ValueKind != JsonValueKind.String) throw StrictPluginConfigService.Failure(400, "invalid_revision");
        if (string.IsNullOrWhiteSpace(value.Value.GetString())) throw StrictPluginConfigService.Failure(428, "revision_required");
        return value.Value.GetString()!;
    }

    private static string LegacyString(JsonElement element, params string[] keys)
    {
        if (element.ValueKind != JsonValueKind.Object) return "";
        foreach (var key in keys)
            if (element.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String) return value.GetString() ?? "";
        return "";
    }

    private static JsonElement LegacyConfig(JsonElement element)
    {
        foreach (var name in new[] { "config", "Config" })
            if (element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Object) return value.Clone();
        return element.Clone();
    }
}
