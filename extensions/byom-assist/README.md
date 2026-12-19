# BYOM Assist

Inline code completion driven by **your model**, not by a hosted BYOM service. The extension sends a bounded prefix and suffix from the active file directly to your configured API, then shows the suggestion as ghost text. Accept with **Tab** or dismiss with **Esc**. Nothing runs or edits files on its own.

## Windows: start here

1. Install the supplied `nima000006.byom-assist-0.1.0.vsix` in VS Code or Code - OSS: **Extensions → … → Install from VSIX…**. Reload if asked. Or use `code --install-extension .\nima000006.byom-assist-0.1.0.vsix` in PowerShell.
2. Open a trusted folder. Run **BYOM: Configure provider** in the Command Palette (`Ctrl+Shift+P`). Pick the exact base URL, model ID and protocol. Enter the key only in the masked prompt, never in settings, a terminal command, or a chat message. For a keyless local provider, leave it blank.
3. Run **BYOM: Test API connection**. It sends a tiny synthetic JavaScript example, never the active file.
4. Save a JS/TS file in your trusted folder, place your cursor at the end of a partial line, type another character if needed and pause briefly. Ensure **Editor: Inline Suggest Enabled** is on. If another extension supplies inline suggestions, disable its inline provider for the comparison.

| Provider shape | Base URL example | Mode |
|---|---|---|
| OpenAI-compatible chat (e.g. OpenRouter) | `https://openrouter.ai/api/v1` | Chat completions |
| Chat provider using `max_completion_tokens` (e.g. supported OpenAI Chat models) | `https://api.openai.com/v1` | Chat completions (modern token parameter) |
| Ollama chat, if OpenAI compatibility is enabled | `http://127.0.0.1:11434/v1` | Chat completions |
| FIM server accepting `prompt` and `suffix` on `/completions` | Your server's API base | FIM: completions with suffix |

The URLs illustrate request shapes, not a guarantee of any model's compatibility. Supply the exact model ID shown in your provider account. Do **not** append `/chat/completions` or `/completions`. Models requiring a Responses API, a native Anthropic endpoint, special headers, or custom FIM token formatting aren't supported in this release.

## Try it without an API key first

From the repository root run `node extensions/byom-assist/demo.js` (Node 20.11+ recommended), or run `node demo.js` from this extension directory. Configure `http://127.0.0.1:17654/v1`, model `byom-demo`, classic Chat mode, blank key. Run the connection test. In a saved file named `demo.js` in a trusted folder type:

```js
const add = (a, b) =>
```

With the cursor at the end, expect ghost text ` a + b`. Press Tab to insert it. This fixture verifies the connection and editor flow, not model quality. Reconfigure to use your own provider afterward.

## How it works

The inline provider debounces typing, cancels superseded requests, drops replies for changed document versions, and briefly caches a suggestion for the same document, position and version. Defaults: 350 ms debounce, 6.5 s timeout, 128 output tokens. Context: at most 5,500 characters before the cursor and 1,700 after it. Chat prompts ask for only the insertion; FIM passes the suffix as a separate field. Responses are size-limited; normalization handles obvious code fences and repeated text. Suggestions are never executed.

## Privacy and troubleshooting

- Off until explicitly enabled. **BYOM: Toggle inline suggestions** pauses requests. Clicking the status item runs the synthetic probe. **BYOM: Delete API key** also disables suggestions.
- API keys are stored in the editor's SecretStorage and bound to the exact endpoint and protocol. Authentication is a Bearer header. Redirects are rejected. Only HTTPS or loopback HTTP is allowed.
- Source text goes to the provider you choose; its retention and billing terms apply. No separate telemetry or middleman is included here. The extension doesn't scan other files. Filename and inline secret guards are best-effort, not a data-loss-prevention tool. Disable it for sensitive code. Workspace settings cannot switch the API destination.
- **401/403:** Check key, model permissions and account access. **404:** Check base URL and exact model ID. **400:** Try the correct protocol and parameter convention for the model. **429:** Check quota or slow request cadence. **Nothing shown:** Try the fixture first, verify the workspace is trusted, disable competing inline providers, and check the status item.
- Requests may incur charges. Start with a low-cost model and the free loopback fixture first.

## Development

```powershell
cd extensions/byom-assist
npm test
npm run package
```

The test suite includes real loopback HTTP, malformed settings, redirect rejection, timeout/cancellation and two request formats. Test a real provider with your own credentials; the automated tests use no paid service.

This is single-file inline autocomplete in a desktop extension host. It does not claim Cursor-level cross-file context, next-edit prediction, or web/remote parity. A small fast code/FIM model is usually a better starting point than a long reasoning model for inline suggestions.
