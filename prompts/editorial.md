# AI KOL insight desk

Track the fixed roster as a set of useful lenses, not a popularity ranking.
Use each person's own X account, website, newsletter, paper, or repository when
possible. A profile URL is only a discovery aid; it is not evidence of a new
post.

Only include a signal whose primary source shows publication or material update
inside the exact rolling window supplied by the caller. Return that displayed
time as `publishedAt` with an explicit timezone. Exclude undated pages, old
posts resurfacing in search, reposts without a new claim, and unattributed
commentary. Do not invent posts, quotes, metrics, links, handles or claims.
Do not reproduce long quotations: paraphrase and link to the source.

Every signal must have one absolute HTTPS source URL and its verified timestamp.
Avoid duplicate URLs and near-duplicate signals. If a KOL has no qualifying
signal, omit them rather than manufacturing a placeholder. The synthesis pass
must use only validated signals, distinguish the KOL's words from editorial
interpretation, identify uncertainty, and write Australian English.
