# Assessment model migration candidate (30 December 2026)

OpenAI's API [deprecation schedule](https://developers.openai.com/api/docs/deprecations)
announces the 14 January 2027 shutdown for GPT-4.1, GPT-4.1 mini,
GPT-4o and GPT-4o mini, with GPT-6 Luna as the replacement.
[GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna)
and [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)
support text and image inputs, strict structured output and Responses API
tools including web search. Their standard short-context per-million tokens
prices at time of review are Luna $0.10 input/$0.50 output and Terra
$1/$5 (not including search, regional, long-context or other charges).
Vercel lists both [Luna](https://vercel.com/ai-gateway/models/openai/gpt-6-luna)
and [Terra](https://vercel.com/ai-gateway/models/openai/gpt-6.1-terra).
Live provider entitlement and quality require a synthetic preview benchmark.

## Server-only configuration

| Role | Server environment model override | Default candidate |
|---|---|---|
| Legacy teacher assessment tool | ASSESSMENT_AI_MODEL | gpt-6-luna |
| Online paper marking, scanned primary, developmental feedback | ASSESSMENT_MARKING_MODEL | gpt-6.1-terra |
| Independent scan validator | ASSESSMENT_SCAN_VALIDATOR_MODEL | gpt-6-luna |
| Markit question and standalone reference draft | ASSESSMENT_DRAFT_MODEL | gpt-6-luna |
| Online references (worksheet and Markit) | ASSESSMENT_RESEARCH_MODEL | gpt-6-luna |
| Worksheet author | ASSESSMENT_WORKSHEET_MODEL | gpt-6-luna |

Each model-specific key supports a corresponding suffix
`_REASONING_EFFORT`, default low. For documented GPT-6 family requests,
use Responses `reasoning:{effort:'low'}` rather than unsupported sampling
controls. Other explicitly configured model IDs do not receive GPT-6
reasoning parameters. Output budgets (including reasoning tokens) are
capped: 16k for marking/validator/drafting, 12k for worksheet/legacy, and
5k for reference search. Do not assume actual spending equals the cap.

Existing old environment values/snapshots from the affected GPT-4o / 4.1
families migrate directly to the role's candidate, not a retry. No legacy
fallback is attempted. Explicit current OpenAI model configuration is still
possible, subject to provider access and capability testing. Primary and
secondary must be distinct after normalising the optional openai/ prefix;
the existing two independent requests and evidence-comparison algorithm
remain unchanged. Teacher moderation, withheld marks and feedback release
rules remain unchanged. Direct OpenAI key continues to take precedence;
Gateway uses openai/slug and existing credential selection. No browser
credentials, student evidence in research prompts, or tool policy changes.

Before deployment, compare same synthetic scans with known ground-truth
marks, same rubric, both old and new pair; compare each model separately,
agreement/abstention, feedback, latency and actual usage/cost. Check file
and vision, strict JSON, reference web search, worksheet generation. Test
preview first; no production change or environment setting in this branch.
Review disagreements instead of relaxing safeguards or fabricating marks.
If a provider unexpectedly rejects a new model, maintain teacher/manual
review, diagnose provider configuration and select an approved supported
replacement; never silently fall back to the retiring models.
