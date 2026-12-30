using System.Globalization;
using System.Text.Json;

namespace ScumWarden.Server.Services;

/// <summary>
/// Read-only projection for the statistics/operations pages.
///
/// The native bridge exposes the same four routes, but the managed panel used
/// to return 404 for them.  Keeping this projection over the durable native
/// state makes the local/managed panel behave like the hosted native panel
/// without adding another runtime scan or writing SCUM.db.
/// </summary>
public sealed class OperationsStatsReader
{
    private readonly PluginConfigStore _store;

    public OperationsStatsReader(PluginConfigStore store)
    {
        _store = store;
    }

    public object GetPlayers(int limit, string? sort, string? query)
    {
        var rows = SnapshotRows()
            .Where(row => MatchesQuery(row, query))
            .ToList();

        var sortKey = (sort ?? string.Empty).Trim().ToLowerInvariant();
        rows.Sort((left, right) =>
        {
            var result = sortKey switch
            {
                "headshots" => CompareNumber(right, left, "headshots"),
                "locks" or "lockspicked" => CompareNumber(right, left, "locks_picked", "locksPicked"),
                "deaths" => CompareNumber(right, left, "deaths"),
                "playtime" => CompareNumber(right, left, "minutes_survived", "minutesSurvived"),
                "animals" => CompareNumber(right, left, "animals_killed", "animalsKilled"),
                "players" => CompareNumber(right, left, "prisoner_kills", "playerKills"),
                _ => CompareNumber(right, left, "kills")
            };
            return result != 0
                ? result
                : StringComparer.OrdinalIgnoreCase.Compare(Text(left, "name"), Text(right, "name"));
        });

        return new
        {
            source = "SCUM.db read-only snapshot",
            readOnly = true,
            offlineIncluded = true,
            generatedAtUtc = DateTimeOffset.UtcNow,
            capabilities = Capabilities(),
            players = rows
                .Take(Math.Clamp(limit, 1, 2500))
                .Select(ToObject)
                .ToArray()
        };
    }

    public object GetPlayer(string? profileId, string? steamId, string? name)
    {
        var cleanProfile = (profileId ?? string.Empty).Trim();
        var cleanSteam = (steamId ?? string.Empty).Trim();
        var cleanName = (name ?? string.Empty).Trim();
        if (cleanProfile.Length == 0 && cleanSteam.Length == 0 && cleanName.Length == 0)
        {
            return new
            {
                source = "SCUM.db read-only snapshot",
                readOnly = true,
                error = "player identity is missing"
            };
        }

        var player = SnapshotRows().FirstOrDefault(row =>
            (cleanProfile.Length > 0 && string.Equals(Text(row, "profileId", "id"), cleanProfile, StringComparison.OrdinalIgnoreCase)) ||
            (cleanSteam.Length > 0 && string.Equals(Text(row, "steamId", "user_id"), cleanSteam, StringComparison.OrdinalIgnoreCase)) ||
            (cleanName.Length > 0 && string.Equals(Text(row, "name"), cleanName, StringComparison.OrdinalIgnoreCase)));

        if (player.ValueKind == JsonValueKind.Undefined)
        {
            return new
            {
                source = "SCUM.db read-only snapshot",
                readOnly = true,
                error = "player was not found in the latest SCUM.db snapshot"
            };
        }

        var resolvedProfile = Text(player, "profileId", "id");
        var resolvedSteam = Text(player, "steamId", "user_id");
        var resolvedName = Text(player, "name");
        return new
        {
            source = "SCUM.db read-only snapshot + gameplay_*.log",
            readOnly = true,
            player = ToObject(player),
            capabilities = Capabilities(),
            fishingStats = new
            {
                available = false,
                stats = new { },
                reason = "fishing_stats is not present in the managed snapshot"
            },
            lockPicking = GetLockPickingFor(resolvedProfile, resolvedSteam, resolvedName, 100)
        };
    }

    public object GetLockPicking(int limit, string? sort, int eventLimit = 0) =>
        BuildLockPicking(limit, sort, eventLimit, null, null, null);

    public object GetLog(int snapshotLimit, int eventLimit) => new
    {
        source = "read-only audit log",
        snapshots = StateTail("operations-stats", snapshotLimit),
        lockpicking = BuildLockPicking(2000, "successes", eventLimit, null, null, null)
    };

    private object GetLockPickingFor(string profileId, string steamId, string name, int eventLimit) =>
        BuildLockPicking(1, "successes", eventLimit, profileId, steamId, name);

    private object BuildLockPicking(
        int limit,
        string? sort,
        int eventLimit,
        string? profileId,
        string? steamId,
        string? name)
    {
        var scanState=_store.GetStateReadOnly("operations-lockpick-status");
        var ready=Bool(scanState,"ready") && DateTimeOffset.TryParse(Text(scanState,"updatedUtc"),CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal,out var updated) && DateTimeOffset.UtcNow-updated<TimeSpan.FromSeconds(120);
        var records = StateRecords("operations-lockpick-v2")
            .Where(row => MatchesIdentity(row, profileId, steamId, name))
            .ToArray();
        var aggregates = new Dictionary<string, LockAggregate>(StringComparer.OrdinalIgnoreCase);
        var events = new List<object>();
        foreach (var record in records)
        {
            var key = First(Text(record, "steamId"), Text(record, "profileId"));
            if (key.Length == 0) continue;
            if (!aggregates.TryGetValue(key, out var aggregate))
            {
                aggregate = new LockAggregate
                {
                    ProfileId = Text(record, "profileId"),
                    SteamId = Text(record, "steamId"),
                    Name = Text(record, "name"), AssessmentReady=ready
                };
                aggregates[key] = aggregate;
            }

            var success = Bool(record, "success");
            var elapsed = Math.Max(0, Number(record, "elapsedSeconds"));
            var failedAttempts = Math.Max(0, (long)Number(record, "failedAttempts"));
            if (Number(record, "schemaVersion") != 2 || !double.IsFinite(elapsed)) continue;
            aggregate.Add(success, elapsed, failedAttempts);
            if (Bool(record,"reviewEligible")) {
                aggregate.OtherOwnerStats.Add(success,elapsed,failedAttempts);
                aggregate.AddSub(aggregate.OtherOwnerLockTypes,Text(record,"lockType"),success,elapsed,failedAttempts);
            } else if (Text(record,"ownership")=="self") aggregate.OwnSessions++;
            else if (Text(record,"ownership")=="unknown") aggregate.UnknownOwnership++;
            else aggregate.ExcludedTargets++;
            var lockType = Text(record, "lockType");
            if (lockType.Length > 0)
            {
                aggregate.LockTypes[lockType] = aggregate.LockTypes.TryGetValue(lockType, out var count) ? count + 1 : 1;
                aggregate.AddSub(aggregate.LockTypeStats, lockType, success, elapsed, failedAttempts);
            }
            var target = Text(record, "targetObject");
            if (target.Length > 0)
            {
                aggregate.AddSub(aggregate.TargetStats, target, success, elapsed, failedAttempts);
            }
            if (eventLimit > 0)
            {
                events.Add(ToObject(record));
                if (events.Count > Math.Clamp(eventLimit,1,500)) events.RemoveAt(0);
            }
        }

        var ordered = aggregates.Values.ToList();
        var sortKey = (sort ?? string.Empty).Trim().ToLowerInvariant();
        ordered.Sort((left, right) =>
        {
            var result = sortKey switch
            {
                "rate" or "successrate" => right.SuccessRate.CompareTo(left.SuccessRate),
                "attemptsrate" or "attemptsuccessrate" => right.AttemptSuccessRate.CompareTo(left.AttemptSuccessRate),
                "sessions" or "attempts" => right.Sessions.CompareTo(left.Sessions),
                "failedattempts" => right.FailedAttempts.CompareTo(left.FailedAttempts),
                "elapsed" => right.TotalElapsedSeconds.CompareTo(left.TotalElapsedSeconds),
                "fastest" => left.MinimumElapsedSeconds.CompareTo(right.MinimumElapsedSeconds),
                _ => right.Successes.CompareTo(left.Successes)
            };
            return result != 0 ? result : StringComparer.OrdinalIgnoreCase.Compare(left.Name, right.Name);
        });

        return new
        {
            source = "gameplay_*.log",
            available = true,
            schemaVersion=2, assessmentReady=ready, updatedUtc=Text(scanState,"updatedUtc"), historyLimit=5000, historyScope="retained parsed observations",
            logFilesAvailable = records.Select(r=>Text(r,"logFile")).Where(x=>x.Length>0).Distinct().Count(),
            eventsParsed = records.Length,
            players = ordered.Take(Math.Clamp(limit, 1, 2000)).Select(item => item.ToObject()).ToArray(),
            events = events.AsEnumerable().Reverse().ToArray()
        };
    }

    private JsonElement[] SnapshotRows()
    {
        foreach (var stateRow in StateRecords("operations-stats").Reverse())
        {
            if (stateRow.ValueKind != JsonValueKind.Object ||
                !stateRow.TryGetProperty("rows", out var rows) ||
                rows.ValueKind != JsonValueKind.Array)
            {
                continue;
            }

            return rows.EnumerateArray().Select(row => row.Clone()).ToArray();
        }

        return Array.Empty<JsonElement>();
    }

    private JsonElement[] StateRecords(string key)
    {
        var state = _store.GetStateReadOnly(key);
        return state.ValueKind == JsonValueKind.Array
            ? state.EnumerateArray().Select(row => row.Clone()).ToArray()
            : Array.Empty<JsonElement>();
    }

    private object[] StateTail(string key, int limit) =>
        StateRecords(key)
            .Reverse()
            .Take(Math.Clamp(limit, 1, 50))
            .Reverse()
            .Select(ToObject)
            .ToArray();

    private static bool MatchesQuery(JsonElement row, string? query)
    {
        var clean = (query ?? string.Empty).Trim();
        if (clean.Length == 0) return true;
        return Text(row, "name").Contains(clean, StringComparison.OrdinalIgnoreCase) ||
            Text(row, "steamId", "user_id").Contains(clean, StringComparison.OrdinalIgnoreCase) ||
            Text(row, "profileId", "id").Equals(clean, StringComparison.OrdinalIgnoreCase);
    }

    private static bool MatchesIdentity(JsonElement row, string? profileId, string? steamId, string? name)
    {
        if (!string.IsNullOrWhiteSpace(steamId)) return Text(row,"steamId")==steamId;
        if (!string.IsNullOrWhiteSpace(profileId)) return Text(row,"profileId")==profileId;
        return string.IsNullOrWhiteSpace(name) || Text(row,"name").Equals(name,StringComparison.OrdinalIgnoreCase);
    }

    private static object Capabilities() => new
    {
        source = "SCUM.db read-only + gameplay_*.log",
        offlinePlayersIncluded = true,
        survivalStats = "snapshot rows from native read-only worker",
        lockPicking = new
        {
            databaseSuccessCounter = "survival_stats.locks_picked",
            logSessions = true,
            success = true,
            elapsedSeconds = true,
            failedAttempts = true,
            targetObject = true,
            lockType = true,
            durationKind = "session", attemptTimingAvailable = false, skillAtEventAvailable = false,
            dataQuality = "retained parsed gameplay records; not lifetime history; flag and squad relations unavailable"
        }
    };

    private static int CompareNumber(JsonElement left, JsonElement right, params string[] keys) =>
        Number(left, keys).CompareTo(Number(right, keys));

    private static string First(params string[] values) => values.FirstOrDefault(value => !string.IsNullOrWhiteSpace(value)) ?? string.Empty;

    private static string Text(JsonElement row, params string[] keys)
    {
        if (row.ValueKind != JsonValueKind.Object) return string.Empty;
        foreach (var property in row.EnumerateObject())
        {
            if (!keys.Any(key => property.Name.Equals(key, StringComparison.OrdinalIgnoreCase))) continue;
            return property.Value.ValueKind switch
            {
                JsonValueKind.String => property.Value.GetString() ?? string.Empty,
                JsonValueKind.Number => property.Value.ToString(),
                JsonValueKind.True => "true",
                JsonValueKind.False => "false",
                _ => string.Empty
            };
        }
        return string.Empty;
    }

    private static double Number(JsonElement row, params string[] keys)
    {
        var text = Text(row, keys);
        return double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var value) ? value : 0;
    }

    private static bool Bool(JsonElement row, params string[] keys) =>
        bool.TryParse(Text(row, keys), out var value) && value;

    private static object ToObject(JsonElement row) =>
        JsonSerializer.Deserialize<object>(row.GetRawText(), WardenJson.Options) ?? new { };

    private sealed class LockAggregate
    {
        public string ProfileId { get; init; } = string.Empty;
        public string SteamId { get; init; } = string.Empty;
        public string Name { get; init; } = string.Empty;
        public long Sessions { get; private set; }
        public long Successes { get; private set; }
        public long FailedSessions { get; private set; }
        public long FailedAttempts { get; private set; }
        public double TotalElapsedSeconds { get; private set; }
        public double SuccessElapsedSeconds { get; private set; }
        public double FailedElapsedSeconds { get; private set; }
        public double MinimumElapsedSeconds { get; private set; }
        public double MaximumElapsedSeconds { get; private set; }
        public Dictionary<string, long> LockTypes { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, LockSubAggregate> LockTypeStats { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, LockSubAggregate> TargetStats { get; } = new(StringComparer.OrdinalIgnoreCase);

        public LockSubAggregate OtherOwnerStats { get; } = new();
        public bool AssessmentReady {get;init;}
        public Dictionary<string,LockSubAggregate> OtherOwnerLockTypes { get; } = new(StringComparer.OrdinalIgnoreCase);
        public long OwnSessions, UnknownOwnership, ExcludedTargets;
        public double SuccessRate => Sessions == 0 ? 0 : Successes * 100d / Sessions;
        public double AttemptSuccessRate => Successes + FailedAttempts == 0 ? 0 : Successes * 100d / (Successes + FailedAttempts);

        public void Add(bool success, double elapsed, long failedAttempts)
        {
            Sessions++;
            if (success)
            {
                Successes++;
                SuccessElapsedSeconds += elapsed;
            }
            else
            {
                FailedSessions++;
                FailedElapsedSeconds += elapsed;
            }
            FailedAttempts += failedAttempts;
            TotalElapsedSeconds += elapsed;
            if (Sessions == 1 || elapsed < MinimumElapsedSeconds) MinimumElapsedSeconds = elapsed;
            if (Sessions == 1 || elapsed > MaximumElapsedSeconds) MaximumElapsedSeconds = elapsed;
        }

        public void AddSub(Dictionary<string, LockSubAggregate> target, string key, bool success, double elapsed, long failedAttempts)
        {
            if (!target.TryGetValue(key, out var sub))
            {
                sub = new LockSubAggregate();
                target[key] = sub;
            }
            sub.Add(success, elapsed, failedAttempts);
        }

        public object ToObject() => new
        {
            profileId = ProfileId,
            steamId = SteamId,
            name = Name,
            sessions = Sessions,
            successes = Successes,
            failedSessions = FailedSessions,
            failedAttempts = FailedAttempts,
            totalAttempts = Successes + FailedAttempts,
            successRate = SuccessRate,
            attemptSuccessRate = AttemptSuccessRate,
            totalElapsedSeconds = TotalElapsedSeconds,
            averageElapsedSeconds = Sessions == 0 ? 0 : TotalElapsedSeconds / Sessions,
            averageSuccessElapsedSeconds = Successes == 0 ? 0 : SuccessElapsedSeconds / Successes,
            averageFailedElapsedSeconds = FailedSessions == 0 ? 0 : FailedElapsedSeconds / FailedSessions,
            averageFailedAttemptsPerSession = Sessions == 0 ? 0 : FailedAttempts / (double)Sessions,
            minimumElapsedSeconds = MinimumElapsedSeconds,
            maximumElapsedSeconds = MaximumElapsedSeconds,
            lockTypes = LockTypes,
            lockTypeStats = LockTypeStats.Select(pair => pair.Value.ToObject(pair.Key)).ToArray(),
            targetStats = TargetStats.Select(pair => pair.Value.ToObject(pair.Key)).ToArray(),
            schemaVersion = 2, durationKind = "session", skillAtEventAvailable = false, attemptTimingAvailable = false,
            otherOwnerStats = OtherOwnerStats.ToObject("other-player-chests-and-doors"),
            otherOwnerLockTypeStats = OtherOwnerLockTypes.Select(pair=>pair.Value.ToObject(pair.Key)).ToArray(),
            assessmentReady=AssessmentReady, reviewFlag = AssessmentReady && OtherOwnerStats.ReviewFlag, reviewMinimumSessions = 10, reviewSuccessThresholdPercent = 70,
            ownSessions = OwnSessions, unknownOwnershipSessions = UnknownOwnership, excludedTargetSessions = ExcludedTargets
        };
    }

    private sealed class LockSubAggregate
    {
        private long _sessions;
        private long _successes;
        private long _failedSessions;
        private long _failedAttempts;
        private double _elapsed;
        private double _successElapsed;
        private double _failedElapsed;
        private double _minimum;
        private double _maximum;

        public void Add(bool success, double elapsed, long failedAttempts)
        {
            _sessions++;
            if (success) { _successes++; _successElapsed += elapsed; }
            else { _failedSessions++; _failedElapsed += elapsed; }
            _failedAttempts += failedAttempts;
            _elapsed += elapsed;
            if (_sessions == 1 || elapsed < _minimum) _minimum = elapsed;
            if (_sessions == 1 || elapsed > _maximum) _maximum = elapsed;
        }

        public bool ReviewFlag => _sessions>=10 && _successes+_failedAttempts>=10 && _successes*100 > (_successes+_failedAttempts)*70;
        public object ToObject(string name) => new
        {
            name,
            sessions = _sessions,
            successes = _successes,
            failedSessions = _failedSessions,
            failedAttempts = _failedAttempts,
            totalAttempts = _successes + _failedAttempts,
            successRate = _sessions == 0 ? 0 : _successes * 100d / _sessions,
            attemptSuccessRate = _successes + _failedAttempts == 0 ? 0 : _successes * 100d / (_successes + _failedAttempts),
            totalElapsedSeconds = _elapsed,
            averageElapsedSeconds = _sessions == 0 ? 0 : _elapsed / _sessions,
            averageSuccessElapsedSeconds = _successes == 0 ? 0 : _successElapsed / _successes,
            averageFailedElapsedSeconds = _failedSessions == 0 ? 0 : _failedElapsed / _failedSessions,
            averageFailedAttemptsPerSession = _sessions == 0 ? 0 : _failedAttempts / (double)_sessions,
            minimumElapsedSeconds = _minimum,
            maximumElapsedSeconds = _maximum
        };
    }
}
