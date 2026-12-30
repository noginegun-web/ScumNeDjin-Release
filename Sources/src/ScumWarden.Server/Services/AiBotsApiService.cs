using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace ScumWarden.Server.Services;

public sealed class AiBotsApiService
{
    private const string ModuleKey = "ai-chat-responder";
    private readonly PluginConfigStore _store;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly JsonSerializerOptions _json;
    private readonly SemaphoreSlim _secretGate = new(1, 1);

    public AiBotsApiService(PluginConfigStore store, IHttpClientFactory httpClientFactory, JsonSerializerOptions json)
    {
        _store = store;
        _httpClientFactory = httpClientFactory;
        _json = json;
    }

    public object GetStatus()
    {
        var config = ReadConfig();
        var events = ReadEvents();
        var last = events.LastOrDefault();
        var lastModel = events.LastOrDefault(row =>
        {
            var phase = StringValue(row, "phase", "event", "type");
            return phase.StartsWith("model_", StringComparison.OrdinalIgnoreCase) ||
                   phase.StartsWith("provider_test_", StringComparison.OrdinalIgnoreCase);
        });
        var modelPhase = StringValue(lastModel, "phase", "event", "type");
        var personas = ArrayValue(config, "PersonaLines");
        return new
        {
            enabled = BoolValue(config, "Enabled", false),
            chatRepliesEnabled = BoolValue(config, "ChatRepliesEnabled", false),
            workerStarted = true,
            chatWorkerStarted = true,
            provider = ProviderLabel(config),
            baseUrl = StringValue(config, "BaseUrl"),
            model = StringValue(config, "Model"),
            keyEnv = KeyEnvironment(config),
            keyConfigured = !string.IsNullOrWhiteSpace(ResolveApiKey(config)),
            fallbackEnabled = BoolValue(config, "FallbackEnabled", true),
            fallbackActive = modelPhase.Length > 0 && modelPhase is not "model_ok" and not "provider_test_ok",
            personaCount = personas.Count,
            lastModelEvent = lastModel.ValueKind == JsonValueKind.Object ? lastModel : (JsonElement?)null,
            lastEvent = last.ValueKind == JsonValueKind.Object ? last : (JsonElement?)null
        };
    }

    public async Task<AiBotsOperationResult> GetModelsAsync(CancellationToken cancellationToken)
    {
        var config = ReadConfig();
        var key = ResolveApiKey(config);
        if (string.IsNullOrWhiteSpace(key)) return AiBotsOperationResult.Fail("Ключ выбранного AI-провайдера не настроен.");
        var currentModel = StringValue(config, "Model").Trim();
        AiBotsOperationResult DiscoveryFallback(int status, string warning) => AiBotsOperationResult.Success(new
        {
            provider = ProviderLabel(config),
            currentModel,
            models = currentModel.Length == 0 ? Array.Empty<string>() : new[] { currentModel },
            count = currentModel.Length == 0 ? 0 : 1,
            discoveryOk = false,
            status,
            warning
        });
        var url = ModelsUrl(StringValue(config, "BaseUrl"));
        if (!IsHttps(url)) return AiBotsOperationResult.Fail("Endpoint моделей должен использовать HTTPS.");
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(IntValue(config, "HttpTimeoutSeconds", 12, 2, 60)));
            using var response = await _httpClientFactory.CreateClient(nameof(AiBotsApiService)).SendAsync(request, timeout.Token);
            var body = await response.Content.ReadAsStringAsync(timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                return DiscoveryFallback((int)response.StatusCode,
                    "Каталог моделей провайдера недоступен. Выбранная модель сохранена; проверь её отдельной кнопкой.");
            }

            using var document = JsonDocument.Parse(body);
            var models = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
            if (document.RootElement.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in data.EnumerateArray())
                {
                    var id = StringValue(item, "id").Trim();
                    if (id.Length is > 0 and <= 200) models.Add(id);
                    if (models.Count >= 400) break;
                }
            }
            var discoveryOk = models.Count > 0;
            if (!discoveryOk && currentModel.Length > 0) models.Add(currentModel);
            return AiBotsOperationResult.Success(new
            {
                provider = ProviderLabel(config),
                currentModel,
                models = models.ToArray(),
                count = models.Count,
                discoveryOk,
                status = (int)response.StatusCode,
                warning = discoveryOk ? "" : "Провайдер вернул пустой каталог. Выбранная модель сохранена; проверь её отдельной кнопкой."
            });
        }
        catch (OperationCanceledException)
        {
            return DiscoveryFallback(0,
                "Каталог моделей не ответил до тайм-аута. Выбранная модель сохранена; проверь её отдельной кнопкой.");
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException)
        {
            return DiscoveryFallback(0,
                $"Каталог моделей не прочитан ({ex.GetType().Name}). Выбранная модель сохранена; проверь её отдельной кнопкой.");
        }
    }

    public async Task<AiBotsOperationResult> TestAsync(string? prompt, CancellationToken cancellationToken)
    {
        var config = ReadConfig();
        var key = ResolveApiKey(config);
        if (string.IsNullOrWhiteSpace(key)) return AiBotsOperationResult.Fail("Ключ выбранного AI-провайдера не настроен.");
        var url = ChatUrl(StringValue(config, "BaseUrl"));
        var model = StringValue(config, "Model").Trim();
        if (!IsHttps(url)) return AiBotsOperationResult.Fail("Endpoint модели должен использовать HTTPS.");
        if (model.Length == 0) return AiBotsOperationResult.Fail("Модель не выбрана.");
        var safePrompt = SingleLine(prompt, 220);
        if (safePrompt.Length == 0) safePrompt = "Ответь одним словом по-русски: работает";
        var body = new
        {
            model,
            messages = new object[]
            {
                new { role = "system", content = "Кратко проверь соединение. Не используй markdown." },
                new { role = "user", content = safePrompt }
            },
            temperature = 0.2,
            top_p = 0.9,
            max_tokens = 32
        };
        var stopwatch = Stopwatch.StartNew();
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            request.Content = JsonContent.Create(body, options: _json);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(IntValue(config, "HttpTimeoutSeconds", 12, 2, 60)));
            using var response = await _httpClientFactory.CreateClient(nameof(AiBotsApiService)).SendAsync(request, timeout.Token);
            var responseBody = await response.Content.ReadAsStringAsync(timeout.Token);
            stopwatch.Stop();
            if (!response.IsSuccessStatusCode)
            {
                await AppendTestAuditAsync("provider_test_failed", false, $"HTTP {(int)response.StatusCode}, {stopwatch.ElapsedMilliseconds} ms", safePrompt, "");
                return AiBotsOperationResult.Fail($"Проверка модели не выполнена: HTTP {(int)response.StatusCode}.");
            }
            var answer = ExtractAnswer(responseBody);
            if (answer.Length == 0)
            {
                await AppendTestAuditAsync("provider_test_failed", false, "Пустой ответ модели.", safePrompt, "");
                return AiBotsOperationResult.Fail("Модель вернула пустой ответ.");
            }
            await AppendTestAuditAsync("provider_test_ok", true, $"Модель ответила за {stopwatch.ElapsedMilliseconds} ms.", safePrompt, answer);
            return AiBotsOperationResult.Success(new
            {
                provider = ProviderLabel(config),
                model,
                status = (int)response.StatusCode,
                latencyMs = stopwatch.ElapsedMilliseconds,
                answer
            });
        }
        catch (OperationCanceledException)
        {
            stopwatch.Stop();
            await AppendTestAuditAsync("provider_test_failed", false, $"Тайм-аут, {stopwatch.ElapsedMilliseconds} ms", safePrompt, "");
            return AiBotsOperationResult.Fail("Провайдер не ответил до тайм-аута.");
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException)
        {
            stopwatch.Stop();
            await AppendTestAuditAsync("provider_test_failed", false, ex.GetType().Name, safePrompt, "");
            return AiBotsOperationResult.Fail($"Проверка модели не выполнена: {ex.GetType().Name}.");
        }
    }

    public object GetSecretStatus()
    {
        var config = ReadConfig();
        return new
        {
            envName = KeyEnvironment(config),
            configured = !string.IsNullOrWhiteSpace(ResolveApiKey(config)),
            secretFileExists = File.Exists(SecretPath)
        };
    }

    public async Task<AiBotsOperationResult> SaveSecretAsync(string? envName, string? apiKey, CancellationToken cancellationToken)
    {
        var config = ReadConfig();
        var name = string.IsNullOrWhiteSpace(envName) ? KeyEnvironment(config) : envName.Trim();
        var token = apiKey?.Trim() ?? "";
        if (!System.Text.RegularExpressions.Regex.IsMatch(name, "^[A-Z][A-Z0-9_]{2,63}$"))
            return AiBotsOperationResult.Fail("Некорректное имя переменной ключа.");
        if (token.Length is < 8 or > 4096 || token.Contains('\r') || token.Contains('\n'))
            return AiBotsOperationResult.Fail("Ключ не сохранён: проверь длину и отсутствие переводов строки.");
        await _secretGate.WaitAsync(cancellationToken);
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(SecretPath)!);
            var lines = File.Exists(SecretPath) ? (await File.ReadAllLinesAsync(SecretPath, cancellationToken)).ToList() : new List<string>();
            var replacement = $"{name}={token}";
            var index = lines.FindIndex(line => line.TrimStart().StartsWith(name + "=", StringComparison.Ordinal));
            if (index >= 0) lines[index] = replacement;
            else lines.Add(replacement);
            var temp = SecretPath + ".tmp";
            await File.WriteAllLinesAsync(temp, lines, new UTF8Encoding(false), cancellationToken);
            File.Move(temp, SecretPath, true);
            return AiBotsOperationResult.Success(new { envName = name, configured = true, secretFileExists = true });
        }
        finally
        {
            _secretGate.Release();
        }
    }

    private string SecretPath => Path.Combine(_store.StateRootPath, "ai.env");

    private JsonElement ReadConfig() => _store.GetConfigReadOnly(ModuleKey);

    private IReadOnlyList<JsonElement> ReadEvents()
    {
        var state = _store.GetState(ModuleKey);
        return state.ValueKind == JsonValueKind.Array ? state.EnumerateArray().Select(item => item.Clone()).ToArray() : Array.Empty<JsonElement>();
    }

    private string ResolveApiKey(JsonElement config)
    {
        var envName = KeyEnvironment(config);
        var value = Environment.GetEnvironmentVariable(envName);
        if (!string.IsNullOrWhiteSpace(value)) return value.Trim();
        foreach (var path in new[] { SecretPath, ExpandPath(StringValue(config, "ApiKeyDotEnvPath")) })
        {
            if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) continue;
            foreach (var line in File.ReadLines(path))
            {
                var trimmed = line.Trim();
                if (trimmed.Length == 0 || trimmed.StartsWith('#')) continue;
                var separator = trimmed.IndexOf('=');
                if (separator <= 0 || !string.Equals(trimmed[..separator].Trim(), envName, StringComparison.Ordinal)) continue;
                var token = trimmed[(separator + 1)..].Trim().Trim('"', '\'');
                if (token.Length > 0) return token;
            }
        }
        return "";
    }

    private async Task AppendTestAuditAsync(string phase, bool ok, string message, string question, string answer) =>
        await _store.AppendStateAsync(ModuleKey, new
        {
            utc = DateTimeOffset.UtcNow,
            phase,
            ok,
            player = "panel",
            channel = "server",
            question,
            message,
            answer
        });

    private static string KeyEnvironment(JsonElement config) =>
        string.IsNullOrWhiteSpace(StringValue(config, "ApiKeyEnv")) ? "NVIDIA_API_KEY" : StringValue(config, "ApiKeyEnv").Trim();

    private static string ProviderLabel(JsonElement config)
    {
        var preset = StringValue(config, "ProviderPreset").ToLowerInvariant();
        var url = StringValue(config, "BaseUrl").ToLowerInvariant();
        if (preset == "agentrouter" || url.Contains("agentrouter.org")) return "AgentRouter";
        if (preset == "nvidia" || url.Contains("nvidia.com")) return "NVIDIA NIM";
        return "OpenAI-совместимый API";
    }

    private static string ChatUrl(string baseUrl)
    {
        var value = baseUrl.Trim().TrimEnd('/');
        if (value.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)) return value;
        return value + "/chat/completions";
    }

    private static string ModelsUrl(string baseUrl)
    {
        var value = baseUrl.Trim().TrimEnd('/');
        if (value.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)) value = value[..^"/chat/completions".Length];
        if (value.EndsWith("/models", StringComparison.OrdinalIgnoreCase)) return value;
        return value + "/models";
    }

    private static bool IsHttps(string url) => Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps;

    private static string ExpandPath(string value) => string.IsNullOrWhiteSpace(value) ? "" : Environment.ExpandEnvironmentVariables(value.Trim());

    private static string SingleLine(string? value, int max) =>
        string.Join(' ', (value ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).Trim()[..Math.Min(max, string.Join(' ', (value ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).Trim().Length)];

    private static string ExtractAnswer(string body)
    {
        using var document = JsonDocument.Parse(body);
        if (!document.RootElement.TryGetProperty("choices", out var choices) || choices.ValueKind != JsonValueKind.Array) return "";
        var first = choices.EnumerateArray().FirstOrDefault();
        if (first.ValueKind != JsonValueKind.Object || !first.TryGetProperty("message", out var message) ||
            !message.TryGetProperty("content", out var content)) return "";
        return SingleLine(content.GetString(), 300);
    }

    private static string StringValue(JsonElement element, params string[] names)
    {
        if (element.ValueKind != JsonValueKind.Object) return "";
        foreach (var property in element.EnumerateObject())
        {
            if (!names.Any(name => string.Equals(name, property.Name, StringComparison.OrdinalIgnoreCase))) continue;
            return property.Value.ValueKind == JsonValueKind.String ? property.Value.GetString() ?? "" : property.Value.ToString();
        }
        return "";
    }

    private static bool BoolValue(JsonElement element, string name, bool fallback)
    {
        if (element.ValueKind != JsonValueKind.Object) return fallback;
        foreach (var property in element.EnumerateObject())
        {
            if (!string.Equals(name, property.Name, StringComparison.OrdinalIgnoreCase)) continue;
            if (property.Value.ValueKind is JsonValueKind.True or JsonValueKind.False) return property.Value.GetBoolean();
            if (bool.TryParse(property.Value.ToString(), out var parsed)) return parsed;
        }
        return fallback;
    }

    private static int IntValue(JsonElement element, string name, int fallback, int min, int max)
    {
        var value = StringValue(element, name);
        return int.TryParse(value, out var parsed) ? Math.Clamp(parsed, min, max) : fallback;
    }

    private static IReadOnlyList<string> ArrayValue(JsonElement element, string name)
    {
        if (element.ValueKind != JsonValueKind.Object) return Array.Empty<string>();
        foreach (var property in element.EnumerateObject())
        {
            if (!string.Equals(name, property.Name, StringComparison.OrdinalIgnoreCase) || property.Value.ValueKind != JsonValueKind.Array) continue;
            return property.Value.EnumerateArray().Select(item => item.ToString()).Where(item => item.Length > 0).ToArray();
        }
        return Array.Empty<string>();
    }
}

public sealed record AiBotsOperationResult(bool Ok, object? Data, string Error)
{
    public static AiBotsOperationResult Success(object data) => new(true, data, "");
    public static AiBotsOperationResult Fail(string error) => new(false, null, error);
}

public sealed record AiBotsTestRequest(string? Prompt);
public sealed record AiBotsSecretRequest(string? EnvName, string? ApiKey);
