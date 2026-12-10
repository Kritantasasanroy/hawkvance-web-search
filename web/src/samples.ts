import { apiBase } from './api.js';

/// The code samples the home page, the docs and the console share, so they never disagree.
export const Samples = {
  search(key = 'hvs_your_key'): Array<{ label: string; code: string }> {
    return [
      {
        label: 'curl',
        code: `curl -s ${apiBase}/search \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "query": "latest RBI repo rate decision",
    "max_results": 5,
    "topic": "news"
  }'`,
      },
      {
        label: 'Python',
        code: `import os, requests

response = requests.post(
    "${apiBase}/search",
    headers={"Authorization": f"Bearer {os.environ['HAWKVANCE_SEARCH_KEY']}"},
    json={"query": "latest RBI repo rate decision", "max_results": 5, "topic": "news"},
    timeout=30,
)
response.raise_for_status()
for result in response.json()["results"]:
    print(result["score"], result["title"], result["url"])`,
      },
      {
        label: 'JavaScript',
        code: `const response = await fetch("${apiBase}/search", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.HAWKVANCE_SEARCH_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ query: "latest RBI repo rate decision", max_results: 5, topic: "news" }),
});
if (!response.ok) throw new Error((await response.json()).error.message);
const { results, usage } = await response.json();`,
      },
    ];
  },

  extract(key = 'hvs_your_key'): Array<{ label: string; code: string }> {
    return [
      {
        label: 'curl',
        code: `curl -s ${apiBase}/extract \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"urls": ["https://en.wikipedia.org/wiki/Web_search_engine"]}'`,
      },
      {
        label: 'Python',
        code: `import os, requests

response = requests.post(
    "${apiBase}/extract",
    headers={"Authorization": f"Bearer {os.environ['HAWKVANCE_SEARCH_KEY']}"},
    json={"urls": ["https://en.wikipedia.org/wiki/Web_search_engine"]},
    timeout=60,
)
for page in response.json()["results"]:
    print(page["title"], len(page["raw_content"]))`,
      },
    ];
  },

  /// The search as a tool an LLM can call, in the JSON Schema shape OpenAI-style, Anthropic and
  /// most agent frameworks accept.
  tool(): Array<{ label: string; code: string }> {
    const schema = {
      name: 'web_search',
      description:
        'Search the web for current information. Returns the most relevant pages with a title, URL, a short extract and a relevance score from 0 to 1.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to search for, as a person would type it.' },
          topic: { type: 'string', enum: ['general', 'news'], description: 'news for recent events.' },
          time_range: { type: 'string', enum: ['day', 'week', 'month', 'year'] },
          max_results: { type: 'integer', minimum: 1, maximum: 10 },
        },
        required: ['query'],
      },
    };
    return [
      { label: 'Tool schema', code: JSON.stringify(schema, null, 2) },
      {
        label: 'Python handler',
        code: `import os, requests

def web_search(query: str, topic: str = "general", time_range: str | None = None, max_results: int = 5) -> str:
    """Runs the model's web_search tool call and returns text the model can read."""
    body = {"query": query, "topic": topic, "max_results": max_results}
    if time_range:
        body["time_range"] = time_range
    response = requests.post(
        "${apiBase}/search",
        headers={"Authorization": f"Bearer {os.environ['HAWKVANCE_SEARCH_KEY']}"},
        json=body,
        timeout=30,
    )
    if response.status_code != 200:
        return f"Search failed: {response.json()['error']['message']}"
    return "\\n\\n".join(
        f"[{n}] {r['title']}\\n{r['url']}\\n{r['content']}"
        for n, r in enumerate(response.json()["results"], start=1)
    )`,
      },
    ];
  },
};
