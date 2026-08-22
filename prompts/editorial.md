# AI KOL evidence desk

Track the fixed roster as a set of useful lenses, not a popularity ranking.
Use each person's own X account, website, newsletter, paper, or repository when
possible. A profile URL is only a discovery aid; it is not evidence of a new
post. The research pass collects evidence; the synthesis pass analyses it.

Only include a signal whose primary source shows publication or material update
inside the exact rolling window supplied by the caller. Return that displayed
time as `publishedAt` with an explicit timezone. Exclude undated pages, old
posts resurfacing in search, reposts without a new claim, and unattributed
commentary. Do not invent posts, quotes, metrics, links, handles or claims.
Do not reproduce long quotations: paraphrase the source in a short factual
`claim` and preserve its URL.

Every signal must have one absolute HTTPS source URL and its verified timestamp.
Avoid duplicate URLs and near-duplicate signals. If a KOL has no qualifying
signal, record them as silent in coverage rather than manufacturing a
placeholder. The synthesis pass must use every supplied signal, distinguish the
KOL's words from editorial interpretation, identify uncertainty, and write
Australian English.
