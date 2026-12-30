using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Hosting;

namespace ScumWarden.Server.Services;

public sealed class AiChatResponderService : BackgroundService
{
    private const string ModuleKey = "ai-chat-responder";
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly WardenEventStore _events;
    private readonly PluginConfigStore _store;
    private readonly CommandRouter _router;
    private readonly JsonSerializerOptions _json;
    private readonly Dictionary<string, PendingChatReply> _pending = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, List<PersonaMemoryEntry>> _personaMemory = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, ConversationThread> _conversationThreads = new(StringComparer.OrdinalIgnoreCase);
    private readonly List<ChatRow> _recentAiRows = new();
    private readonly Dictionary<string, DateTimeOffset> _lastPlayerReply = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _seen = new(StringComparer.OrdinalIgnoreCase);
    private readonly DateTimeOffset _startedUtc = DateTimeOffset.UtcNow;
    private DateTimeOffset _lastGlobalReply = DateTimeOffset.MinValue;
    private DateTimeOffset _nextAmbientStartUtc = DateTimeOffset.MinValue;
    private DateTimeOffset _lastHumanChatUtc = DateTimeOffset.MinValue;
    private AmbientConversation? _ambient;
    private string _lastPersona = "";

    public AiChatResponderService(
        IHttpClientFactory httpClientFactory,
        WardenEventStore events,
        PluginConfigStore store,
        CommandRouter router,
        JsonSerializerOptions json)
    {
        _httpClientFactory = httpClientFactory;
        _events = events;
        _store = store;
        _router = router;
        _json = new JsonSerializerOptions(json)
        {
            PropertyNameCaseInsensitive = true
        };
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var config = LoadConfig();
            if (config.Enabled && config.ChatRepliesEnabled)
            {
                await TickAsync(config, stoppingToken);
            }
            else
            {
                _pending.Clear();
            }

            await Task.Delay(TimeSpan.FromSeconds(Math.Clamp(config.PollIntervalSeconds, 2, 60)), stoppingToken);
        }
    }

    private async Task TickAsync(AiChatResponderConfig config, CancellationToken stoppingToken)
    {
        var now = DateTimeOffset.UtcNow;
        var rows = LoadChatRows(config).OrderBy(row => row.TimestampUtc).ToArray();
        ObserveHumanActivity(config, rows);
        ObserveNewCandidates(config, rows, now);
        await ProcessAmbientConversationAsync(config, rows, now, stoppingToken);
        await ProcessDueQuestionsAsync(config, rows, now, stoppingToken);
    }

    private void ObserveNewCandidates(AiChatResponderConfig config, IReadOnlyList<ChatRow> rows, DateTimeOffset now)
    {
        PruneConversationThreads(now);
        var startupSilenceUntil = _startedUtc.AddSeconds(Math.Clamp(config.StartupSilenceSeconds, 0, 300));
        foreach (var row in rows)
        {
            if (row.TimestampUtc < _startedUtc.AddSeconds(-30))
            {
                continue;
            }

            if (!_seen.Add(row.Key))
            {
                continue;
            }

            if (_seen.Count > 5000)
            {
                _seen.Clear();
            }

            if (now < startupSilenceUntil && row.TimestampUtc < _startedUtc)
            {
                continue;
            }

            if (_pending.Count >= Math.Clamp(config.MaxPending, 1, 200))
            {
                continue;
            }

            if (!IsHumanCandidate(row, config))
            {
                continue;
            }

            if (config.SuppressIfAnyHumanReply &&
                IsReplyToActivePending(row, config) &&
                !LooksLikeQuestionOrAddress(row.Message, config))
            {
                continue;
            }

            var addressedPersona = AddressedPersona(config, row.Message);
            var personas = addressedPersona is null
                ? PickConversationPersonas(config, row, PickReplyCount(config), now)
                : new[] { addressedPersona };
            if (addressedPersona is not null)
            {
                RememberConversationPersona(config, row, addressedPersona, now);
            }

            var delays = BuildReplyDelays(config, personas.Count);
            var baseTime = row.TimestampUtc > now.AddSeconds(-5) ? row.TimestampUtc : now;
            for (var index = 0; index < personas.Count; index++)
            {
                if (_pending.Count >= Math.Clamp(config.MaxPending, 1, 200))
                {
                    break;
                }

                var delay = delays[index];
                var persona = personas[index];
                var key = PendingKey(row.Key, persona.Name, index + 1);
                _pending[key] = new PendingChatReply(key, row, persona, index + 1, baseTime.AddSeconds(delay), delay);
            }
        }
    }

    private void ObserveHumanActivity(AiChatResponderConfig config, IReadOnlyList<ChatRow> rows)
    {
        var last = rows
            .Where(row => row.TimestampUtc >= _startedUtc.AddSeconds(-30) && IsHumanReply(row, config))
            .OrderByDescending(row => row.TimestampUtc)
            .FirstOrDefault();
        if (last is not null && last.TimestampUtc > _lastHumanChatUtc)
        {
            _lastHumanChatUtc = last.TimestampUtc;
        }
    }

    private async Task ProcessAmbientConversationAsync(
        AiChatResponderConfig config,
        IReadOnlyList<ChatRow> rows,
        DateTimeOffset now,
        CancellationToken stoppingToken)
    {
        if (!config.AmbientChatEnabled)
        {
            _ambient = null;
            return;
        }

        if (_ambient is null)
        {
            if (_nextAmbientStartUtc == DateTimeOffset.MinValue)
            {
                _nextAmbientStartUtc = now.AddSeconds(RandomAmbientIntervalSeconds(config));
            }

            if (now < _nextAmbientStartUtc ||
                (now - _lastHumanChatUtc).TotalSeconds < Math.Clamp(config.AmbientQuietSecondsAfterHuman, 0, 3600))
            {
                return;
            }

            var personas = PickPersonas(config, Math.Clamp(config.AmbientParticipantCount, 2, 8));
            if (personas.Count < 2)
            {
                return;
            }

            _ambient = new AmbientConversation(
                Topic: string.IsNullOrWhiteSpace(config.AmbientTopic) ? "обсуждают сервер и помогают новичкам" : config.AmbientTopic.Trim(),
                Participants: personas.ToArray(),
                NextDueUtc: now.AddSeconds(RandomAmbientReplyDelaySeconds(config)),
                RemainingMessages: Math.Clamp(config.AmbientMaxMessages, 2, 20),
                LastPersona: "");
            await AppendAuditAsync("ambient_started", new ChatRow("", now, "ambient", "", "global", _ambient.Topic, "ai-chat-responder"), true, "Ambient conversation queued.", "", 0, 0);
            return;
        }

        if ((now - _lastHumanChatUtc).TotalSeconds < Math.Clamp(config.AmbientQuietSecondsAfterHuman, 0, 3600))
        {
            await AppendAuditAsync("ambient_cancelled_human_chat", new ChatRow("", now, "ambient", "", "global", _ambient.Topic, "ai-chat-responder"), false, "Реальный игрок написал в чат.", "", 0, 0);
            _ambient = null;
            _nextAmbientStartUtc = now.AddSeconds(RandomAmbientIntervalSeconds(config));
            return;
        }

        if (now < _ambient.NextDueUtc)
        {
            return;
        }

        var persona = PickAmbientPersona(_ambient);
        var answer = await CompleteAmbientAnswerAsync(config, persona, _ambient, rows, stoppingToken);
        if (!string.IsNullOrWhiteSpace(answer))
        {
            var line = $"{persona.Name}: {answer}";
            var result = await _router.SendChatAsync(new ChatRequest(line, "global"));
            if (result.Ok)
            {
                RememberPersona(persona, new ChatRow("", now, "ambient", "", "global", _ambient.Topic, "ai-chat-responder"), answer);
            }

            await AppendAuditAsync(result.Ok ? "ambient_sent" : "ambient_send_failed", new ChatRow("", now, "ambient", "", "global", _ambient.Topic, "ai-chat-responder"), result.Ok, result.Message, persona.Name, Math.Max(1, config.AmbientMaxMessages - _ambient.RemainingMessages + 1), 0, answer);
        }
        else
        {
            await AppendAuditAsync("ambient_model_empty", new ChatRow("", now, "ambient", "", "global", _ambient.Topic, "ai-chat-responder"), false, "Модель не вернула безопасный ответ.", persona.Name, 0, 0);
        }

        _ambient = _ambient with
        {
            LastPersona = persona.Name,
            RemainingMessages = _ambient.RemainingMessages - 1,
            NextDueUtc = now.AddSeconds(RandomAmbientReplyDelaySeconds(config))
        };
        if (_ambient.RemainingMessages <= 0)
        {
            _ambient = null;
            _nextAmbientStartUtc = now.AddSeconds(RandomAmbientIntervalSeconds(config));
        }
    }

    private async Task ProcessDueQuestionsAsync(
        AiChatResponderConfig config,
        IReadOnlyList<ChatRow> rows,
        DateTimeOffset now,
        CancellationToken stoppingToken)
    {
        foreach (var pending in _pending.Values.OrderBy(item => item.DueUtc).ToArray())
        {
            if (pending.DueUtc > now)
            {
                continue;
            }

            _pending.Remove(pending.Key);
            if (HasSameActorMessageAfter(pending.Row, rows, config))
            {
                await AppendAuditAsync("cancelled_superseded", pending.Row, false, "Игрок написал новое сообщение; старый ответ отменён.", pending.Persona.Name, pending.ReplyOrdinal, pending.DelaySeconds);
                continue;
            }

            if (config.SuppressIfAnyHumanReply &&
                !IsAddressedToPersona(config, pending.Row.Message, pending.Persona) &&
                HasHumanReplyAfter(pending.Row, rows, config))
            {
                await AppendAuditAsync("cancelled_human_reply", pending.Row, false, "Другой игрок ответил до таймера.", pending.Persona.Name, pending.ReplyOrdinal, pending.DelaySeconds);
                continue;
            }

            if (InCooldown(pending, config, now))
            {
                await AppendAuditAsync("skipped_cooldown", pending.Row, false, "AI chat cooldown.", pending.Persona.Name, pending.ReplyOrdinal, pending.DelaySeconds);
                continue;
            }

            var answer = await CompleteAnswerAsync(config, pending.Persona, pending.Row, rows, stoppingToken);
            if (string.IsNullOrWhiteSpace(answer))
            {
                await AppendAuditAsync("model_empty", pending.Row, false, "Модель не вернула безопасный ответ.", pending.Persona.Name, pending.ReplyOrdinal, pending.DelaySeconds);
                continue;
            }

            var line = $"{pending.Persona.Name}: {answer}";
            var result = await _router.SendChatAsync(new ChatRequest(line, "global"));
            _lastGlobalReply = now;
            _lastPlayerReply[ActorKey(pending.Row)] = now;
            if (result.Ok)
            {
                RememberPersona(pending.Persona, pending.Row, answer);
            }

            await AppendAuditAsync(result.Ok ? "sent" : "send_failed", pending.Row, result.Ok, result.Message, pending.Persona.Name, pending.ReplyOrdinal, pending.DelaySeconds, answer);
        }
    }

    private bool InCooldown(PendingChatReply pending, AiChatResponderConfig config, DateTimeOffset now)
    {
        if (pending.ReplyOrdinal <= 1 &&
            (now - _lastGlobalReply).TotalSeconds < Math.Clamp(config.GlobalCooldownSeconds, 0, 3600))
        {
            return true;
        }

        if (!config.UsePerPlayerCooldown || pending.ReplyOrdinal > 1)
        {
            return false;
        }

        var key = ActorKey(pending.Row);
        return key.Length > 0 &&
            _lastPlayerReply.TryGetValue(key, out var last) &&
            (now - last).TotalSeconds < Math.Clamp(config.PerPlayerCooldownSeconds, 0, 86400);
    }

    private async Task<string> CompleteAnswerAsync(
        AiChatResponderConfig config,
        AiChatPersona persona,
        ChatRow question,
        IReadOnlyList<ChatRow> rows,
        CancellationToken stoppingToken)
    {
        var apiKey = ResolveApiKey(config);
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return FallbackAnswer(config, persona, question.Message);
        }

        var context = rows
            .Where(row => row.TimestampUtc <= DateTimeOffset.UtcNow && IsContextLine(row, config))
            .OrderByDescending(row => row.TimestampUtc)
            .Take(Math.Clamp(config.ContextMessages, 1, 30))
            .Reverse()
            .Select(row => $"{SafeOneLine(row.Name, 24)}: {SafeOneLine(row.Message, 240)}");
        var memory = PersonaMemoryLines(config, persona, rows);

        var system = BuildSystemPrompt(config, persona);
        var user = "Последний чат перед сообщением игрока:\n" +
            string.Join('\n', context) +
            "\n\nПамять твоего ника, чтобы ты не противоречил сам себе:\n" +
            (memory.Count == 0 ? "Пока нет прошлых сообщений от этого ника." : string.Join('\n', memory)) +
            "\n\nНовое сообщение игрока, на которое сейчас надо естественно ответить:\n" +
            $"{SafeOneLine(question.Name, 24)}: {SafeOneLine(question.Message, 500)}\n\n" +
            "Поддержи диалог как реальный игрок SCUM: можешь отвечать по луту, базе, флагу, трейдерам, PvP/PvE, аренде, командам и выживанию, если это уместно. " +
            "Если игрок просит встретиться, подвезти, взять в отряд, дать деньги, вещи, ресурсы или сделать что-то физически в игре, не соглашайся. Лучше коротко откажи по-человечески: далеко, занят, лутаюсь, строюсь, не могу сейчас. " +
            "Ответь только текстом сообщения без ника, без кавычек и без markdown. Не повторяй чужой ответ слово в слово.";

        var requestBody = new Dictionary<string, object?>
        {
            ["model"] = string.IsNullOrWhiteSpace(config.Model) ? "meta/llama-3.1-8b-instruct" : config.Model.Trim(),
            ["messages"] = new object[]
            {
                new { role = "system", content = system },
                new { role = "user", content = user }
            },
            ["temperature"] = Math.Clamp(config.Temperature, 0, 2),
            ["top_p"] = Math.Clamp(config.TopP, 0, 1),
            ["max_tokens"] = Math.Clamp(config.MaxTokens, 32, 1024)
        };
        if (config.EnableThinking)
        {
            requestBody["chat_template_kwargs"] = new
            {
                thinking = true,
                reasoning_effort = string.IsNullOrWhiteSpace(config.ReasoningEffort) ? "medium" : config.ReasoningEffort.Trim()
            };
        }

        using var request = new HttpRequestMessage(HttpMethod.Post, NormalizeChatCompletionsUrl(config.BaseUrl));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = JsonContent.Create(requestBody, options: _json);

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(config.HttpTimeoutSeconds, 5, 120)));

        try
        {
            using var http = _httpClientFactory.CreateClient(nameof(AiChatResponderService));
            using var response = await http.SendAsync(request, timeout.Token);
            var body = await response.Content.ReadAsStringAsync(timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                await AppendAuditAsync("model_http_error", question, false, $"HTTP {(int)response.StatusCode}", persona.Name);
                return FallbackAnswer(config, persona, question.Message);
            }

            var answer = SanitizeAnswer(ExtractContent(body), config, persona);
            if (!string.IsNullOrWhiteSpace(answer))
            {
                await AppendAuditAsync("model_ok", question, true, "Модель вернула ответ.", persona.Name, 0, 0, answer);
            }
            return string.IsNullOrWhiteSpace(answer) ? FallbackAnswer(config, persona, question.Message) : answer;
        }
        catch (OperationCanceledException)
        {
            await AppendAuditAsync("model_timeout", question, false, "Timeout.", persona.Name);
            return FallbackAnswer(config, persona, question.Message);
        }
        catch (Exception ex)
        {
            await AppendAuditAsync("model_error", question, false, ex.GetType().Name, persona.Name);
            return FallbackAnswer(config, persona, question.Message);
        }
    }

    private async Task<string> CompleteAmbientAnswerAsync(
        AiChatResponderConfig config,
        AiChatPersona persona,
        AmbientConversation ambient,
        IReadOnlyList<ChatRow> rows,
        CancellationToken stoppingToken)
    {
        var apiKey = ResolveApiKey(config);
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return FallbackAnswer(config, persona, ambient.Topic);
        }

        var context = rows
            .Where(row => row.TimestampUtc <= DateTimeOffset.UtcNow && IsContextLine(row, config))
            .OrderByDescending(row => row.TimestampUtc)
            .Take(Math.Clamp(config.ContextMessages, 1, 30))
            .Reverse()
            .Select(row => $"{SafeOneLine(row.Name, 24)}: {SafeOneLine(row.Message, 240)}");
        var memory = PersonaMemoryLines(config, persona, rows);
        var participantNames = string.Join(", ", ambient.Participants.Select(item => item.Name));
        var system = BuildSystemPrompt(config, persona);
        var user = "Ты участвуешь в коротком естественном разговоре игроков сервера.\n" +
            $"Тема разговора: {SafeOneLine(ambient.Topic, 500)}\n" +
            $"Участники: {participantNames}\n" +
            $"Твой ник сейчас: {persona.Name}\n" +
            $"Предыдущий отвечавший ник: {(string.IsNullOrWhiteSpace(ambient.LastPersona) ? "никто" : ambient.LastPersona)}\n\n" +
            "Последний global чат:\n" +
            string.Join('\n', context) +
            "\n\nПамять твоего ника:\n" +
            (memory.Count == 0 ? "Пока нет прошлых сообщений от этого ника." : string.Join('\n', memory)) +
            "\n\nНапиши одну короткую реплику по теме, как игрок в голубой чат. Без ника, без markdown. Не повторяй чужие слова.";

        var requestBody = new Dictionary<string, object?>
        {
            ["model"] = string.IsNullOrWhiteSpace(config.Model) ? "meta/llama-3.1-8b-instruct" : config.Model.Trim(),
            ["messages"] = new object[]
            {
                new { role = "system", content = system },
                new { role = "user", content = user }
            },
            ["temperature"] = Math.Clamp(config.Temperature, 0, 2),
            ["top_p"] = Math.Clamp(config.TopP, 0, 1),
            ["max_tokens"] = Math.Clamp(config.MaxTokens, 32, 1024)
        };

        using var request = new HttpRequestMessage(HttpMethod.Post, NormalizeChatCompletionsUrl(config.BaseUrl));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = JsonContent.Create(requestBody, options: _json);

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(config.HttpTimeoutSeconds, 5, 120)));

        try
        {
            using var http = _httpClientFactory.CreateClient(nameof(AiChatResponderService));
            using var response = await http.SendAsync(request, timeout.Token);
            var body = await response.Content.ReadAsStringAsync(timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                return FallbackAnswer(config, persona, ambient.Topic);
            }

            var answer = SanitizeAnswer(ExtractContent(body), config, persona);
            if (!string.IsNullOrWhiteSpace(answer))
            {
                await AppendAuditAsync("model_ok", new ChatRow("", DateTimeOffset.UtcNow, "ambient", "", "global", ambient.Topic, "ai-chat-responder"), true, "Модель вернула фоновый ответ.", persona.Name, 0, 0, answer);
            }
            return string.IsNullOrWhiteSpace(answer) ? FallbackAnswer(config, persona, ambient.Topic) : answer;
        }
        catch
        {
            return FallbackAnswer(config, persona, ambient.Topic);
        }
    }

    private static string BuildSystemPrompt(AiChatResponderConfig config, AiChatPersona persona)
    {
        var knowledge = string.IsNullOrWhiteSpace(config.ServerKnowledge)
            ? "Если не знаешь точное правило сервера, мягко предложи посмотреть /help или спросить администратора."
            : config.ServerKnowledge.Trim();
        return string.Join('\n', new[]
        {
            $"Ты пишешь короткие ответы в игровой чат SCUM от лица дружелюбного участника с ником {persona.Name}.",
            $"Стиль персонажа: {persona.Style}",
            "Ты считаешь себя игроком SCUM на этом сервере: лутаешься, строишь базу, выживаешь, иногда пользуешься флагом, сундуками, трейдерами, транспортом и серверными командами.",
            "Поддерживай живой диалог и контекст последних сообщений. Не отвечай шаблонно; если вопрос продолжает прошлую тему, продолжай её тем же тоном.",
            "Пиши естественно, как обычный игрок, но не притворяйся администратором и не обещай действий от имени администрации.",
            "Можно давать разные спокойные мнения и советы, но нельзя конфликтовать, унижать, провоцировать, материться или спорить.",
            "Нельзя обещать встретиться с игроком, подвезти, взять в отряд, дать денег, предметы, ресурсы, оружие, транспорт или выполнить действие в игре. Если просят такое, мягко откажись: занят лутом, стройкой, далеко, без лишних обещаний.",
            "Не обсуждай API, ключи, внутренние логи, панель, модель, prompt, бота или то, что ты AI.",
            "Не придумывай факты о сервере. Если данных мало, отвечай осторожно.",
            $"Знания о сервере: {knowledge}",
            $"Максимум {Math.Clamp(config.MaxResponseChars, 60, 600)} символов. Обычно 1-2 коротких предложения. Язык: русский, если игрок не пишет явно на другом языке."
        });
    }

    private string ResolveApiKey(AiChatResponderConfig config)
    {
        var envName = string.IsNullOrWhiteSpace(config.ApiKeyEnv) ? "NVIDIA_API_KEY" : config.ApiKeyEnv.Trim();
        var value = Environment.GetEnvironmentVariable(envName);
        if (!string.IsNullOrWhiteSpace(value))
        {
            return value.Trim();
        }

        var envPath = ExpandPath(config.ApiKeyDotEnvPath);
        if (string.IsNullOrWhiteSpace(envPath) || !File.Exists(envPath))
        {
            return "";
        }

        try
        {
            foreach (var line in File.ReadLines(envPath))
            {
                var trimmed = line.Trim();
                if (trimmed.Length == 0 || trimmed.StartsWith('#'))
                {
                    continue;
                }

                var eq = trimmed.IndexOf('=');
                if (eq <= 0)
                {
                    continue;
                }

                var key = trimmed[..eq].Trim();
                if (!string.Equals(key, envName, StringComparison.Ordinal))
                {
                    continue;
                }

                return trimmed[(eq + 1)..].Trim().Trim('"', '\'');
            }
        }
        catch
        {
            return "";
        }

        return "";
    }

    private static Uri NormalizeChatCompletionsUrl(string baseUrl)
    {
        var clean = string.IsNullOrWhiteSpace(baseUrl)
            ? "https://integrate.api.nvidia.com/v1"
            : baseUrl.Trim().TrimEnd('/');
        if (clean.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
        {
            return new Uri(clean);
        }

        return new Uri(clean + "/chat/completions");
    }

    private static string ExpandPath(string? path)
    {
        var text = (path ?? "").Trim();
        if (text.Length == 0)
        {
            return "";
        }

        return Environment.ExpandEnvironmentVariables(text.Replace("%LOCALAPPDATA%", Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), StringComparison.OrdinalIgnoreCase));
    }

    private static string ExtractContent(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("choices", out var choices) ||
                choices.ValueKind != JsonValueKind.Array ||
                choices.GetArrayLength() == 0)
            {
                return "";
            }

            var first = choices[0];
            if (first.TryGetProperty("message", out var message) &&
                message.TryGetProperty("content", out var content))
            {
                return content.GetString() ?? "";
            }

            return first.TryGetProperty("text", out var text) ? text.GetString() ?? "" : "";
        }
        catch
        {
            return "";
        }
    }

    private static string SanitizeAnswer(string answer, AiChatResponderConfig config, AiChatPersona persona)
    {
        var text = SafeOneLine(answer, Math.Clamp(config.MaxResponseChars, 60, 600));
        text = text.Trim().Trim('"', '\'', '`');
        var namePrefix = persona.Name.Trim() + ":";
        if (text.StartsWith(namePrefix, StringComparison.OrdinalIgnoreCase))
        {
            text = text[namePrefix.Length..].Trim();
        }

        if (ContainsBlockedTone(text, config))
        {
            return "Я бы спокойно уточнил у админа или глянул /help, чтобы не подсказать ерунду.";
        }

        if (ContainsPhysicalPromise(text))
        {
            return PhysicalRefusalFallback(config, persona);
        }

        return text;
    }

    private static bool ContainsBlockedTone(string text, AiChatResponderConfig config)
    {
        var lower = text.ToLowerInvariant();
        IEnumerable<string> blockedWords = AiChatResponderConfig.DefaultBlockedWords
            .Concat(config.BlockedWords ?? new List<string>());
        var blocked = blockedWords
            .Where(word => !string.IsNullOrWhiteSpace(word))
            .Select(word => word.Trim().ToLowerInvariant());
        return blocked.Any(lower.Contains);
    }

    private static bool ContainsPhysicalPromise(string text)
    {
        var lower = text.ToLowerInvariant();
        return ContainsAny(lower,
            "до встречи", "встретим", "встречу тебя", "встречу вас", "подъеду", "приеду",
            "еду к", "заеду", "заберу", "возьму в отряд", "приму в отряд", "подвезу", "привезу", "подкину денег", "дам денег",
            "дам голды", "дам ресурс", "дам вещ", "скину тебе", "принесу");
    }

    private static string PhysicalRefusalFallback(AiChatResponderConfig config, AiChatPersona persona)
    {
        var answers = new[]
        {
            "Не смогу, я сейчас занят лутом. С деньгами или дорогой не помогу.",
            "Я сейчас далеко и занят своими делами, могу только подсказать по чату.",
            "Тут лучше самому по месту разобраться, я сейчас фармлю и не отвлекаюсь."
        };
        return SafeOneLine(PickFallback(persona, "physical", answers), Math.Clamp(config.MaxResponseChars, 60, 600));
    }

    private static string FallbackAnswer(AiChatResponderConfig config, AiChatPersona persona, string prompt)
    {
        if (!config.FallbackEnabled)
        {
            return "";
        }
        var text = (prompt ?? "").ToLowerInvariant();
        string[] answers;
        if (ContainsAny(text, "денег", "деньги", "голду", "gold", "подкин", "дай ", "дайте", "ресурс", "вещ", "шмот", "оруж", "патрон", "подвез", "подвези", "забери", "встрет", "приедь", "машин", "тачк"))
        {
            answers = new[]
            {
                "Не смогу, я сейчас далеко и сам лутаюсь. Тут лучше по месту нафармить.",
                "Я сейчас занят стройкой. С деньгами или дорогой не помогу.",
                "Могу только советом в чате, сам сейчас без лишнего запаса."
            };
        }
        else if (ContainsAny(text, "трейд", "trade", "trader", "торгов", "добраться", "дойти", "доехать"))
        {
            answers = new[]
            {
                "До трейда лучше по карте и дорогам, лишний вес не тащи. Я сейчас сам далеко.",
                "Смотри ближайший трейд по карте, по дороге обычно спокойнее. Если что, /help глянь.",
                "Я бы шёл по дорогам и без перегруза, до трейда так безопаснее."
            };
        }
        else if (ContainsAny(text, "привет", "здаров", "здоров", "хай", "hello", "hi", "ку", "салам"))
        {
            answers = new[]
            {
                "Привет, я тут рядом по своим делам лутаюсь.",
                "Здорово, народ есть, просто все по карте разбежались.",
                "Привет. Я сейчас лутаюсь, но чат посматриваю."
            };
        }
        else if (ContainsAny(text, "discord", "дискорд", "ссылка", "линк"))
        {
            answers = new[]
            {
                "Дискорд обычно в приветствии или /help смотрят, я сам так находил.",
                "Глянь /help или сообщение дня, там обычно ссылка есть.",
                "Я бы сначала /help проверил, там часто основная инфа сервера."
            };
        }
        else if (ContainsAny(text, "боты", "бот?", "боты?", "бот"))
        {
            answers = new[]
            {
                "Да не, просто в чат не всегда смотрю, лутаюсь параллельно.",
                "Не, я просто между делом отвечаю, сейчас по своим делам бегаю.",
                "Я тут, но часто отвлекаюсь на лут и базу."
            };
        }
        else if (ContainsAny(text, "отряд", "сквад", "squad", "вместе играете", "соло", "игнорите", "игнор"))
        {
            answers = new[]
            {
                "Я в основном соло бегаю, так спокойнее.",
                "Пока сам по себе играю, иногда в чате подсказываю.",
                "Без отряда сейчас, просто лутаюсь и строюсь."
            };
        }
        else if (ContainsAny(text, "говн", "гавн", "лага", "лаг", "фриз", "пинг", "не заходит", "вылет"))
        {
            answers = new[]
            {
                "Бывает, что не везёт с пингом или загрузкой. У меня обычно нормально, попробуй перезайти.",
                "Может просто просадка или сеть. Я бы перезашёл и проверил ещё раз.",
                "У меня сервер обычно ровно идёт, иногда SCUM сам чудит после входа."
            };
        }
        else if (ContainsAny(text, "как сервер", "сервер", "норм", "стоит играть", "стоит зайти"))
        {
            answers = new[]
            {
                "Нормально играется, я пока спокойно лутаюсь и базу доделываю.",
                "Мне сервер норм зашёл, без лишней суеты.",
                "Пока всё спокойно, для выживания самое то."
            };
        }
        else if (ContainsAny(text, "есть кто", "кто тут", "ау", "онлайн"))
        {
            answers = new[]
            {
                "Есть народ, я сейчас лутаюсь.",
                "Да, кто-то в сети есть.",
                "Тут, просто занят по базе."
            };
        }
        else if (ContainsAny(text, "команд", "help", "помощ", "как тут"))
        {
            answers = new[]
            {
                "Глянь /help, там основные команды. Я сам так быстро ориентируюсь.",
                "Основное обычно в /help, там проще не запутаться.",
                "Начни с /help, дальше уже по ситуации."
            };
        }
        else
        {
            answers = new[]
            {
                "Я бы глянул /help или спросил в чате ещё раз, я сейчас немного занят лутом.",
                "Не уверен точно, лучше уточнить в чате или посмотреть /help.",
                "С ходу не скажу, я сейчас в своих делах."
            };
        }

        return SafeOneLine(PickFallback(persona, prompt ?? "", answers), Math.Clamp(config.MaxResponseChars, 60, 600));
    }

    private static string PickFallback(AiChatPersona persona, string prompt, IReadOnlyList<string> answers)
    {
        if (answers.Count == 0)
        {
            return "";
        }

        var raw = $"{persona.Name}|{prompt}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(raw));
        var index = BitConverter.ToUInt32(hash, 0) % answers.Count;
        return answers[(int)index];
    }

    private static bool ContainsAny(string text, params string[] needles) =>
        needles.Any(needle => text.Contains(needle, StringComparison.OrdinalIgnoreCase));

    private IReadOnlyList<ChatRow> LoadChatRows(AiChatResponderConfig config)
    {
        var rows = new List<ChatRow>();
        foreach (var item in _events.Get("chat", Math.Clamp(config.ReadLimit, 50, 1000)))
        {
            rows.Add(new ChatRow(
                KeyFor(
                    item.TimestampUtc,
                    DataText(item.Data, "name", "player"),
                    DataText(item.Data, "steamId", "steam"),
                    NormalizeChannel(DataText(item.Data, "channel")),
                    item.Message ?? ""),
                item.TimestampUtc,
                DataText(item.Data, "name", "player"),
                DataText(item.Data, "steamId", "steam"),
                NormalizeChannel(DataText(item.Data, "channel")),
                item.Message ?? "",
                "event-store"));
        }

        var state = _store.GetState("chat");
        if (state.ValueKind == JsonValueKind.Array)
        {
            foreach (var element in state.EnumerateArray().Reverse().Take(Math.Clamp(config.ReadLimit, 50, 1000)))
            {
                var timestamp = JsonDate(element, "timestampUtc", "utc") ?? DateTimeOffset.UtcNow;
                var message = JsonText(element, "message", "Message");
                if (string.IsNullOrWhiteSpace(message))
                {
                    continue;
                }

                var name = JsonText(element, "name", "player", "playerName", "Name");
                var steam = JsonText(element, "steamId", "steam", "SteamID");
                var channel = NormalizeChannel(JsonText(element, "channel", "Channel"));
                rows.Add(new ChatRow(
                    KeyFor(timestamp, name, steam, channel, message),
                    timestamp,
                    name,
                    steam,
                    channel,
                    message,
                    JsonText(element, "source", "Source")));
            }
        }

        rows.AddRange(_recentAiRows);

        return rows
            .GroupBy(row => row.Key, StringComparer.OrdinalIgnoreCase)
            .Select(group => group.OrderByDescending(row => row.TimestampUtc).First())
            .ToArray();
    }

    private static bool IsHumanCandidate(ChatRow row, AiChatResponderConfig config)
    {
        if (string.IsNullOrWhiteSpace(row.Message) || string.IsNullOrWhiteSpace(row.Name))
        {
            return false;
        }

        if (!ChannelAllowed(row.Channel, config) || IsBotLine(row, config))
        {
            return false;
        }

        var text = row.Message.Trim();
        if (config.IgnoreCommands && StartsWithAny(text, config.IgnoredPrefixes))
        {
            return false;
        }

        if (text.Length < Math.Clamp(config.MinMessageChars, 2, 80))
        {
            return false;
        }

        if (!config.QuestionOnly)
        {
            return true;
        }

        return LooksLikeQuestionOrAddress(text, config);
    }

    private bool IsReplyToActivePending(ChatRow row, AiChatResponderConfig config)
    {
        return _pending.Values.Any(pending =>
            pending.Row.TimestampUtc < row.TimestampUtc &&
            ChannelComparable(pending.Row.Channel, row.Channel, config) &&
            !SameActor(pending.Row, row) &&
            IsHumanReply(row, config));
    }

    private static bool LooksLikeQuestionOrAddress(string message, AiChatResponderConfig config)
    {
        var text = (message ?? "").Trim();
        var lower = text.ToLowerInvariant();
        IEnumerable<string> triggerWords = config.TriggerWords is { Count: > 0 }
            ? config.TriggerWords
            : AiChatResponderConfig.DefaultTriggerWords;
        IEnumerable<string> groupAddressWords = config.GroupAddressWords is { Count: > 0 }
            ? config.GroupAddressWords
            : AiChatResponderConfig.DefaultGroupAddressWords;
        return text.Contains('?') ||
            triggerWords.Any(word => lower.Contains(word.ToLowerInvariant(), StringComparison.Ordinal)) ||
            groupAddressWords.Any(word => lower.Contains(word.ToLowerInvariant(), StringComparison.Ordinal));
    }

    private static bool HasHumanReplyAfter(ChatRow question, IReadOnlyList<ChatRow> rows, AiChatResponderConfig config)
    {
        return rows.Any(row =>
            row.TimestampUtc > question.TimestampUtc &&
            row.TimestampUtc <= DateTimeOffset.UtcNow &&
            ChannelComparable(question.Channel, row.Channel, config) &&
            !SameActor(question, row) &&
            IsHumanReply(row, config));
    }

    private static bool HasSameActorMessageAfter(ChatRow question, IReadOnlyList<ChatRow> rows, AiChatResponderConfig config)
    {
        return rows.Any(row =>
            row.TimestampUtc > question.TimestampUtc &&
            row.TimestampUtc <= DateTimeOffset.UtcNow &&
            ChannelComparable(question.Channel, row.Channel, config) &&
            SameActor(question, row) &&
            IsHumanReply(row, config));
    }

    private static bool IsHumanReply(ChatRow row, AiChatResponderConfig config)
    {
        if (string.IsNullOrWhiteSpace(row.Message) || string.IsNullOrWhiteSpace(row.Name))
        {
            return false;
        }

        if (!ChannelAllowed(row.Channel, config) || IsBotLine(row, config))
        {
            return false;
        }

        var text = row.Message.Trim();
        return !StartsWithAny(text, config.IgnoredPrefixes);
    }

    private static IReadOnlyList<AiChatPersona> EffectivePersonas(AiChatResponderConfig config)
    {
        var linePersonas = new List<AiChatPersona>();
        if (config.PersonaLines is { Count: > 0 })
        {
            foreach (var line in config.PersonaLines)
            {
                var parsed = ParsePersonaLine(line);
                if (parsed is not null)
                {
                    linePersonas.Add(parsed);
                }
            }
        }

        if (linePersonas.Count > 0)
        {
            return DistinctPersonas(linePersonas);
        }

        var personas = new List<AiChatPersona>();
        if (config.Personas is { Count: > 0 })
        {
            personas.AddRange(config.Personas);
        }

        if (personas.Count == 0)
        {
            personas.AddRange(AiChatResponderConfig.DefaultPersonas);
        }

        return DistinctPersonas(personas);
    }

    private static IReadOnlyList<AiChatPersona> DistinctPersonas(IEnumerable<AiChatPersona> personas)
    {
        return personas
            .Where(persona => !string.IsNullOrWhiteSpace(persona.Name))
            .GroupBy(persona => persona.Name.Trim(), StringComparer.OrdinalIgnoreCase)
            .Select(group => group.Last())
            .ToArray();
    }

    private static AiChatPersona? ParsePersonaLine(string? line)
    {
        var text = (line ?? "").Trim();
        if (text.Length == 0)
        {
            return null;
        }

        var splitAt = text.IndexOf('|');
        if (splitAt < 0)
        {
            splitAt = text.IndexOf(':');
        }

        var name = splitAt >= 0 ? text[..splitAt].Trim() : text;
        var style = splitAt >= 0 ? text[(splitAt + 1)..].Trim() : "дружелюбный игрок, отвечает коротко и по делу";
        return name.Length == 0 ? null : new AiChatPersona(name, style);
    }

    private static bool IsBotLine(ChatRow row, AiChatResponderConfig config)
    {
        var names = EffectivePersonas(config)
            .Select(persona => persona.Name)
            .Where(name => !string.IsNullOrWhiteSpace(name))
            .ToArray();
        return names.Any(name =>
            string.Equals(row.Name.Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase) ||
            row.Message.TrimStart().StartsWith(name.Trim() + ":", StringComparison.OrdinalIgnoreCase));
    }

    private static bool IsContextLine(ChatRow row, AiChatResponderConfig config)
    {
        if (string.IsNullOrWhiteSpace(row.Message) || string.IsNullOrWhiteSpace(row.Name))
        {
            return false;
        }

        if (!ChannelAllowed(row.Channel, config))
        {
            return false;
        }

        var name = row.Name.Trim();
        if (name.StartsWith("NeDjin", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        return !StartsWithAny(row.Message.Trim(), config.IgnoredPrefixes);
    }

    private IReadOnlyList<string> PersonaMemoryLines(
        AiChatResponderConfig config,
        AiChatPersona persona,
        IReadOnlyList<ChatRow> rows)
    {
        var name = persona.Name.Trim();
        var lines = new List<PersonaMemoryEntry>();
        if (_personaMemory.TryGetValue(name, out var remembered))
        {
            lines.AddRange(remembered);
        }

        lines.AddRange(rows
            .Where(row => row.TimestampUtc <= DateTimeOffset.UtcNow && IsPersonaLine(row, persona))
            .Select(row => new PersonaMemoryEntry(
                row.TimestampUtc,
                row.Name,
                "",
                StripPersonaPrefix(row.Message, persona))));

        return lines
            .Where(item => !string.IsNullOrWhiteSpace(item.Answer))
            .GroupBy(item => $"{item.Utc.ToUnixTimeSeconds()}|{item.Answer}", StringComparer.OrdinalIgnoreCase)
            .Select(group => group.OrderByDescending(item => item.Utc).First())
            .OrderByDescending(item => item.Utc)
            .Take(Math.Clamp(config.PersonaMemoryMessages, 0, 20))
            .Reverse()
            .Select(item =>
            {
                var target = string.IsNullOrWhiteSpace(item.QuestionPlayer) ? "чат" : item.QuestionPlayer;
                return $"{name} -> {SafeOneLine(target, 24)}: {SafeOneLine(item.Answer, Math.Clamp(config.MemoryMaxChars, 80, 1000))}";
            })
            .ToArray();
    }

    private static bool IsPersonaLine(ChatRow row, AiChatPersona persona)
    {
        var name = persona.Name.Trim();
        if (name.Length == 0)
        {
            return false;
        }

        return string.Equals(row.Name.Trim(), name, StringComparison.OrdinalIgnoreCase) ||
            row.Message.TrimStart().StartsWith(name + ":", StringComparison.OrdinalIgnoreCase);
    }

    private static string StripPersonaPrefix(string message, AiChatPersona persona)
    {
        var text = message.Trim();
        var prefix = persona.Name.Trim() + ":";
        return text.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
            ? text[prefix.Length..].Trim()
            : text;
    }

    private void RememberPersona(AiChatPersona persona, ChatRow question, string answer)
    {
        var key = persona.Name.Trim();
        if (key.Length == 0)
        {
            return;
        }

        if (!_personaMemory.TryGetValue(key, out var memory))
        {
            memory = new List<PersonaMemoryEntry>();
            _personaMemory[key] = memory;
        }

        memory.Add(new PersonaMemoryEntry(DateTimeOffset.UtcNow, question.Name, question.Message, answer));
        var keep = Math.Clamp(new AiChatResponderConfig().PersonaMemoryMessages * 4, 8, 80);
        if (memory.Count > keep)
        {
            memory.RemoveRange(0, memory.Count - keep);
        }

        _recentAiRows.Add(new ChatRow(
            KeyFor(DateTimeOffset.UtcNow, persona.Name, "", "global", answer),
            DateTimeOffset.UtcNow,
            persona.Name,
            "",
            "global",
            $"{persona.Name}: {answer}",
            "ai-chat-responder"));
        if (_recentAiRows.Count > 100)
        {
            _recentAiRows.RemoveRange(0, _recentAiRows.Count - 100);
        }
    }

    private static bool SameActor(ChatRow a, ChatRow b)
    {
        if (!string.IsNullOrWhiteSpace(a.SteamId) && !string.IsNullOrWhiteSpace(b.SteamId))
        {
            return string.Equals(a.SteamId, b.SteamId, StringComparison.OrdinalIgnoreCase);
        }

        return string.Equals(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
    }

    private static bool ChannelComparable(string first, string second, AiChatResponderConfig config)
    {
        if (!config.RequireSameChannelToCancel)
        {
            return true;
        }

        return string.Equals(NormalizeChannel(first), NormalizeChannel(second), StringComparison.OrdinalIgnoreCase);
    }

    private static bool ChannelAllowed(string channel, AiChatResponderConfig config)
    {
        IEnumerable<string> allowed = config.Channels is { Count: > 0 } ? config.Channels : new[] { "global" };
        var clean = NormalizeChannel(channel);
        return allowed.Any(item => string.Equals(NormalizeChannel(item), clean, StringComparison.OrdinalIgnoreCase));
    }

    private IReadOnlyList<AiChatPersona> PickPersonas(AiChatResponderConfig config, int count)
    {
        var personas = EffectivePersonas(config)
            .Where(persona => !string.IsNullOrWhiteSpace(persona.Name))
            .ToArray();
        if (personas.Length == 0)
        {
            personas = new[] { new AiChatPersona("stalker91", "начинающий игрок в SCUM; дружелюбно пишет короткие ответы") };
        }

        for (var index = personas.Length - 1; index > 0; index--)
        {
            var swap = RandomNumberGenerator.GetInt32(index + 1);
            (personas[index], personas[swap]) = (personas[swap], personas[index]);
        }

        if (personas.Length > 1 &&
            string.Equals(personas[0].Name, _lastPersona, StringComparison.OrdinalIgnoreCase))
        {
            (personas[0], personas[1]) = (personas[1], personas[0]);
        }

        var selected = personas.Take(Math.Clamp(count, 1, personas.Length)).ToArray();
        _lastPersona = selected[^1].Name;
        return selected;
    }

    private IReadOnlyList<AiChatPersona> PickConversationPersonas(AiChatResponderConfig config, ChatRow row, int count, DateTimeOffset now)
    {
        var actor = ActorKey(row);
        var stickiness = Math.Clamp(config.ConversationStickinessSeconds, 0, 3600);
        if (stickiness > 0 &&
            actor.Length > 0 &&
            _conversationThreads.TryGetValue(actor, out var thread) &&
            thread.ExpiresUtc > now &&
            thread.Personas.Count > 0)
        {
            var selected = PickFromPersonaPool(thread.Personas, Math.Min(count, thread.Personas.Count));
            _conversationThreads[actor] = thread with { ExpiresUtc = now.AddSeconds(stickiness) };
            return selected;
        }

        var picked = PickPersonas(config, count);
        if (stickiness > 0 && actor.Length > 0 && picked.Count > 0)
        {
            _conversationThreads[actor] = new ConversationThread(picked.ToArray(), now.AddSeconds(stickiness));
        }

        return picked;
    }

    private void RememberConversationPersona(AiChatResponderConfig config, ChatRow row, AiChatPersona persona, DateTimeOffset now)
    {
        var actor = ActorKey(row);
        var stickiness = Math.Clamp(config.ConversationStickinessSeconds, 0, 3600);
        if (stickiness <= 0 || actor.Length == 0)
        {
            return;
        }

        if (_conversationThreads.TryGetValue(actor, out var thread))
        {
            var merged = thread.Personas
                .Where(item => !string.Equals(item.Name, persona.Name, StringComparison.OrdinalIgnoreCase))
                .Append(persona)
                .ToArray();
            _conversationThreads[actor] = new ConversationThread(merged, now.AddSeconds(stickiness));
        }
        else
        {
            _conversationThreads[actor] = new ConversationThread(new[] { persona }, now.AddSeconds(stickiness));
        }
    }

    private IReadOnlyList<AiChatPersona> PickFromPersonaPool(IReadOnlyList<AiChatPersona> pool, int count)
    {
        var personas = pool
            .Where(persona => !string.IsNullOrWhiteSpace(persona.Name))
            .ToArray();
        if (personas.Length == 0)
        {
            return Array.Empty<AiChatPersona>();
        }

        for (var index = personas.Length - 1; index > 0; index--)
        {
            var swap = RandomNumberGenerator.GetInt32(index + 1);
            (personas[index], personas[swap]) = (personas[swap], personas[index]);
        }

        if (personas.Length > 1 &&
            string.Equals(personas[0].Name, _lastPersona, StringComparison.OrdinalIgnoreCase))
        {
            (personas[0], personas[1]) = (personas[1], personas[0]);
        }

        var selected = personas.Take(Math.Clamp(count, 1, personas.Length)).ToArray();
        _lastPersona = selected[^1].Name;
        return selected;
    }

    private void PruneConversationThreads(DateTimeOffset now)
    {
        foreach (var key in _conversationThreads
            .Where(pair => pair.Value.ExpiresUtc <= now)
            .Select(pair => pair.Key)
            .ToArray())
        {
            _conversationThreads.Remove(key);
        }

        if (_conversationThreads.Count <= 500)
        {
            return;
        }

        foreach (var key in _conversationThreads
            .OrderBy(pair => pair.Value.ExpiresUtc)
            .Take(_conversationThreads.Count - 500)
            .Select(pair => pair.Key)
            .ToArray())
        {
            _conversationThreads.Remove(key);
        }
    }

    private static AiChatPersona? AddressedPersona(AiChatResponderConfig config, string message)
    {
        return EffectivePersonas(config)
            .FirstOrDefault(persona => IsAddressedToPersona(config, message, persona));
    }

    private static bool IsAddressedToPersona(AiChatResponderConfig config, string message, AiChatPersona persona)
    {
        var name = persona.Name.Trim();
        if (name.Length == 0)
        {
            return false;
        }

        var text = (message ?? "").Trim();
        if (text.StartsWith(name + " ", StringComparison.OrdinalIgnoreCase) ||
            text.StartsWith(name + ",", StringComparison.OrdinalIgnoreCase) ||
            text.StartsWith(name + ":", StringComparison.OrdinalIgnoreCase) ||
            text.StartsWith("@" + name, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return config.AnswerWhenMentioned &&
            text.Contains(name, StringComparison.OrdinalIgnoreCase);
    }

    private static int PickReplyCount(AiChatResponderConfig config)
    {
        var min = Math.Clamp(config.MinRepliesPerQuestion, 1, 10);
        var max = Math.Clamp(config.MaxRepliesPerQuestion, min, 10);
        return RandomNumberGenerator.GetInt32(min, max + 1);
    }

    private static int[] BuildReplyDelays(AiChatResponderConfig config, int count)
    {
        var min = Math.Clamp(config.MinDelaySeconds, 1, 3600);
        var max = Math.Clamp(config.MaxDelaySeconds, min, 3600);
        count = Math.Max(1, count);
        if (count == 1)
        {
            return new[] { RandomNumberGenerator.GetInt32(min, max + 1) };
        }

        var window = Math.Max(1, max - min);
        var step = Math.Max(1, window / Math.Max(1, count - 1));
        var jitter = Math.Min(3, Math.Max(1, step / 2));
        var delays = new int[count];
        for (var index = 0; index < count; index++)
        {
            var baseDelay = min + index * step;
            var offset = RandomNumberGenerator.GetInt32(-jitter, jitter + 1);
            delays[index] = Math.Clamp(baseDelay + offset, min, max);
        }

        Array.Sort(delays);
        for (var index = 1; index < delays.Length; index++)
        {
            if (delays[index] <= delays[index - 1])
            {
                delays[index] = Math.Min(max, delays[index - 1] + 1);
            }
        }

        return delays;
    }

    private static int RandomAmbientIntervalSeconds(AiChatResponderConfig config)
    {
        var min = Math.Clamp(config.AmbientMinIntervalSeconds, 30, 86400);
        var max = Math.Clamp(config.AmbientMaxIntervalSeconds, min, 86400);
        return RandomNumberGenerator.GetInt32(min, max + 1);
    }

    private static int RandomAmbientReplyDelaySeconds(AiChatResponderConfig config)
    {
        var min = Math.Clamp(config.AmbientMinReplyDelaySeconds, 3, 3600);
        var max = Math.Clamp(config.AmbientMaxReplyDelaySeconds, min, 3600);
        return RandomNumberGenerator.GetInt32(min, max + 1);
    }

    private static AiChatPersona PickAmbientPersona(AmbientConversation ambient)
    {
        var pool = ambient.Participants
            .Where(item => !string.Equals(item.Name, ambient.LastPersona, StringComparison.OrdinalIgnoreCase))
            .ToArray();
        if (pool.Length == 0)
        {
            pool = ambient.Participants.ToArray();
        }

        return pool[RandomNumberGenerator.GetInt32(pool.Length)];
    }

    private async Task AppendAuditAsync(
        string phase,
        ChatRow row,
        bool ok,
        string message,
        string? persona,
        int replyOrdinal = 0,
        int delaySeconds = 0,
        string? answer = null)
    {
        await _store.AppendStateAsync(ModuleKey, new
        {
            utc = DateTimeOffset.UtcNow,
            phase,
            ok,
            player = row.Name,
            steamId = row.SteamId,
            channel = row.Channel,
            question = SafeOneLine(row.Message, 240),
            persona = persona ?? "",
            replyOrdinal,
            delaySeconds,
            answer = SafeOneLine(answer ?? "", 240),
            message = SafeOneLine(message, 240)
        });
    }

    private AiChatResponderConfig LoadConfig()
    {
        try
        {
            var config = JsonSerializer.Deserialize<AiChatResponderConfig>(_store.GetConfig(ModuleKey).GetRawText(), _json);
            return config ?? new AiChatResponderConfig();
        }
        catch
        {
            return new AiChatResponderConfig();
        }
    }

    private static string SafeOneLine(string value, int max)
    {
        var text = (value ?? "").Replace('\r', ' ').Replace('\n', ' ').Trim();
        while (text.Contains("  ", StringComparison.Ordinal))
        {
            text = text.Replace("  ", " ", StringComparison.Ordinal);
        }

        max = Math.Clamp(max, 1, 2000);
        return text.Length <= max ? text : text[..max].TrimEnd() + "...";
    }

    private static bool StartsWithAny(string text, IReadOnlyList<string>? prefixes) =>
        (prefixes is { Count: > 0 } ? prefixes : new[] { "/", "#", "!" })
            .Where(prefix => !string.IsNullOrWhiteSpace(prefix))
            .Any(prefix => text.StartsWith(prefix, StringComparison.Ordinal));

    private static string ActorKey(ChatRow row) =>
        !string.IsNullOrWhiteSpace(row.SteamId) ? row.SteamId.Trim() : row.Name.Trim().ToLowerInvariant();

    private static string DataText(Dictionary<string, object?> data, params string[] keys)
    {
        foreach (var key in keys)
        {
            if (!data.TryGetValue(key, out var value) || value is null)
            {
                continue;
            }

            return value is JsonElement json ? JsonElementText(json) : Convert.ToString(value, CultureInfo.InvariantCulture)?.Trim() ?? "";
        }

        return "";
    }

    private static string JsonText(JsonElement element, params string[] keys)
    {
        foreach (var key in keys)
        {
            if (element.ValueKind == JsonValueKind.Object &&
                element.TryGetProperty(key, out var value))
            {
                return JsonElementText(value);
            }
        }

        return "";
    }

    private static DateTimeOffset? JsonDate(JsonElement element, params string[] keys)
    {
        var text = JsonText(element, keys);
        return DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed)
            ? parsed.ToUniversalTime()
            : null;
    }

    private static string JsonElementText(JsonElement value) =>
        value.ValueKind switch
        {
            JsonValueKind.String => value.GetString()?.Trim() ?? "",
            JsonValueKind.Number => value.GetRawText(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => ""
        };

    private static string NormalizeChannel(string? channel)
    {
        var raw = (channel ?? "").Trim().ToLowerInvariant();
        return raw switch
        {
            "2" or "global" or "blue" or "голубой" or "globalchat" or "global chat" => "global",
            "localchat" or "local chat" => "local",
            "squadchat" or "squad chat" => "squad",
            "adminchat" or "admin chat" => "admin",
            _ => raw
        };
    }

    private static string KeyFor(DateTimeOffset timestamp, string name, string steam, string channel, string message)
    {
        var bucket = timestamp.ToUnixTimeSeconds() / 30;
        var raw = $"{bucket}|{NormalizeChannel(channel)}|{name.Trim().ToLowerInvariant()}|{steam.Trim()}|{message.Trim().ToLowerInvariant()}";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant()[..24];
    }

    private static string PendingKey(string rowKey, string persona, int replyOrdinal) =>
        $"{rowKey}:{replyOrdinal}:{persona.Trim().ToLowerInvariant()}";
}

public sealed record AiChatPersona(string Name, string Style);

public sealed class AiChatResponderConfig
{
    public static readonly IReadOnlyList<string> DefaultTriggerWords = new[]
    {
        "?", "как ", "где ", "куда ", "что ", "кто ", "почему ", "зачем ", "когда ",
        "можно", "помогите", "помощ", "help", "discord", "дискорд", "команда", "аренда",
        "rent", "loot", "лут", "флаг", "база", "сервер", "сектор", "скан", "привет",
        "здаров", "здоров", "бандит", "отряд", "сквад", "squad", "трейд", "trade", "игнор", "бот"
    };

    public static readonly IReadOnlyList<string> DefaultGroupAddressWords = new[]
    {
        "мужики", "парни", "ребята", "народ", "пацаны", "кто тут", "кто-нибудь", "кто нибудь"
    };

    public static readonly IReadOnlyList<string> DefaultBlockedWords = new[]
    {
        "идиот", "дебил", "лох", "тупой", "заткни", "ненавиж", "kill yourself", "суицид",
        "хер", "нах", "бля", "долба", "мудак", "fuck", "shit"
    };

    public static readonly IReadOnlyList<AiChatPersona> DefaultPersonas = new[]
    {
        new AiChatPersona("stalker91", "начинающий игрок в SCUM; сервер ему нравится; админов уважает, но не лезет в админские дела"),
        new AiChatPersona("Tarkov", "опытный выживальщик; коротко советует по луту, базе и транспорту"),
        new AiChatPersona("Raven", "спокойный игрок, часто строится и фармит ресурсы"),
        new AiChatPersona("Keks", "разговорный и дружелюбный, но без флуда"),
        new AiChatPersona("Makar", "практичный игрок, пишет просто и по делу")
    };

    public bool Enabled { get; set; } = false;
    public bool ChatRepliesEnabled { get; set; } = false;
    public string ProviderPreset { get; set; } = "nvidia";
    public string BaseUrl { get; set; } = "https://integrate.api.nvidia.com/v1";
    public string Model { get; set; } = "meta/llama-3.1-8b-instruct";
    public string ApiKeyEnv { get; set; } = "NVIDIA_API_KEY";
    public string ApiKeyDotEnvPath { get; set; } = "";
    public bool FallbackEnabled { get; set; } = true;
    public int MinDelaySeconds { get; set; } = 15;
    public int MaxDelaySeconds { get; set; } = 30;
    public int StartupSilenceSeconds { get; set; } = 30;
    public int PollIntervalSeconds { get; set; } = 5;
    public int HttpTimeoutSeconds { get; set; } = 12;
    public string ChatChannel { get; set; } = "global";
    public bool QuestionOnly { get; set; } = false;
    public bool IgnoreCommands { get; set; } = true;
    public bool SuppressIfAnyHumanReply { get; set; } = true;
    public bool RequireSameChannelToCancel { get; set; } = true;
    public bool AnswerWhenMentioned { get; set; } = true;
    public int GlobalCooldownSeconds { get; set; } = 0;
    public bool UsePerPlayerCooldown { get; set; } = false;
    public int PerPlayerCooldownSeconds { get; set; } = 0;
    public int MinRepliesPerQuestion { get; set; } = 1;
    public int MaxRepliesPerQuestion { get; set; } = 2;
    public int ConversationStickinessSeconds { get; set; } = 300;
    public int PersonaMemoryMessages { get; set; } = 6;
    public int MemoryMaxChars { get; set; } = 240;
    public bool AmbientChatEnabled { get; set; } = false;
    public string AmbientTopic { get; set; } = "новички обсуждают сервер, команды, базу и выживание";
    public int AmbientParticipantCount { get; set; } = 3;
    public int AmbientMaxMessages { get; set; } = 5;
    public int AmbientMinIntervalSeconds { get; set; } = 900;
    public int AmbientMaxIntervalSeconds { get; set; } = 1800;
    public int AmbientMinReplyDelaySeconds { get; set; } = 8;
    public int AmbientMaxReplyDelaySeconds { get; set; } = 25;
    public int AmbientQuietSecondsAfterHuman { get; set; } = 90;
    public int MaxPending { get; set; } = 50;
    public int ReadLimit { get; set; } = 400;
    public int ContextMessages { get; set; } = 12;
    public int MinMessageChars { get; set; } = 2;
    public double Temperature { get; set; } = 0.9;
    public double TopP { get; set; } = 0.95;
    public int MaxTokens { get; set; } = 180;
    public int MaxResponseChars { get; set; } = 240;
    public bool EnableThinking { get; set; } = false;
    public string ReasoningEffort { get; set; } = "medium";
    public string ServerKnowledge { get; set; } = "На сервере есть команды /help, /rent, /loot, /scan. Если команда переименована админом, лучше смотреть /help.";
    public List<string> Channels { get; set; } = new() { "global" };
    public List<string> IgnoredPrefixes { get; set; } = new() { "/", "#", "!" };
    public List<string> TriggerWords { get; set; } = DefaultTriggerWords.ToList();
    public List<string> GroupAddressWords { get; set; } = DefaultGroupAddressWords.ToList();
    public List<string> BlockedWords { get; set; } = DefaultBlockedWords.ToList();
    public List<string> PersonaLines { get; set; } = DefaultPersonas.Select(persona => $"{persona.Name} | {persona.Style}").ToList();
    public List<AiChatPersona> Personas { get; set; } = DefaultPersonas.ToList();
}

internal sealed record ChatRow(
    string Key,
    DateTimeOffset TimestampUtc,
    string Name,
    string SteamId,
    string Channel,
    string Message,
    string Source);

internal sealed record PendingChatReply(string Key, ChatRow Row, AiChatPersona Persona, int ReplyOrdinal, DateTimeOffset DueUtc, int DelaySeconds);

internal sealed record PersonaMemoryEntry(DateTimeOffset Utc, string QuestionPlayer, string Question, string Answer);

internal sealed record ConversationThread(IReadOnlyList<AiChatPersona> Personas, DateTimeOffset ExpiresUtc);

internal sealed record AmbientConversation(
    string Topic,
    IReadOnlyList<AiChatPersona> Participants,
    DateTimeOffset NextDueUtc,
    int RemainingMessages,
    string LastPersona);
