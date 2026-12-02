# Natural-language search — lexicon and model development

How the single-line search (P3) decides what a sentence means across the estate
directory and the unit search, how flat size is judged, and how the distilled
teacher/student model (P4/P5) will be built and gated.

Epic: [#145](https://github.com/monitus2022/HK_Housing_Datahub/issues/145).
This document is the repository-side record; the issue carries the discussion.

## 1. Purpose and constraints

One utterance becomes one query spec. There is no chat, no session memory, no
text-to-SQL and no backend:

- runs entirely in the browser, so no per-request inference and no hosting cost;
- the sentence parser is deterministic and is bundled only when
  `VITE_FEATURE_NL_SEARCH=true`; production builds set it in
  `frontend/.env.production`, and a flag-off build tree-shakes it out (the
  gazetteer index remains, about 1.7 kB gzipped);
- the user must get exactly what they asked for in the output dataset, or be
  told what could not be represented — never a quiet approximation.

The model, when it exists, is a **second opinion**: the lexicon parses first, and
the model is only offered the slots the lexicon abstained on. It can add
capability, never silently replace a confident parse.

## 2. What runs today

`frontend/src/lib/lexicon.ts`, in fixed order. Each understood phrase is removed
from the remainder, so leftovers are reported rather than re-matched.

| Step | Examples | Slot |
|---|---|---|
| out-of-scope | `shenzhen`, `深圳` | refuse the whole sentence |
| bedrooms | `2 bed`, `3 room`, `兩房`, `六房` | `bedrooms` (`4+` above 3) |
| area | `500-700 sq ft`, `under 600 ft`, `500至700呎`, `500至700尺`, `50至70平方米` | `minNetArea` / `maxNetArea` |
| vague size | `small`, `middle size`, `大單位` | marked default + band hints (see §3) |
| per-ft² price | `under 15k per sq ft`, `10k to 15k psf`, `每呎一萬五以下`, `每尺一萬五以下`, `每呎約2萬以下`, `呎價一萬五以上` | `minNetFtPrice` / `maxNetFtPrice` |
| price | `under 6m`, `5m to 8m`, `600萬以下`, `500萬至800萬` | `minPrice` / `maxPrice` |
| sort | `cheapest`, `most active`, `最平`, `最活躍` | `sort` |
| unsupported | `sea view`, `quiet`, `parking`, `near MTR`, `海景`, `近地鐵` | `Ignored:` |
| MTR line | `island line`, `tko line`, `港島綫`, `東鐵線` | `mtrLine` |
| school net | `school net 41`, `校網 41`, `41校網` | `schoolNet` (by name — see §7) |
| estate | `太古城`, `Taikoo Shing`, `Mei Foo Sun Chuen` | text query, combined with the other slots |
| place | `TKO`, `KT`, `Sha Tin`, `葵芳`, `奧運站`, `east`, `港島東` | region / subregion / district |
| building age | `new`, `new build`, `newly built`, `新樓` | `maxBuildingAge = 5` (marked default) |

Estate names are matched against the estates the dashboard already loads, so
nothing is bundled or fetched twice: the parser receives the list and builds a
name index once per array. `太古城 兩房 under 6m` applies the estate as the text
query and the bedrooms and price as filters. A name shared by several estates is
applied with a count (`Amoy Gardens (2 estates)`) rather than picking one. The
match is exact, longest-span-first, capped at six words and a three-character
minimum — no typo tolerance, because a wrong estate is worse than an unrecognised
one. It runs **before** the place step: `Mei Foo Sun Chuen` starts with the
district name `Mei Foo`, and place-first would apply the district and leave the
rest unrecognised. One consequence: an estate whose name contains an unsupported
concept (`Sea View`-style names) is consumed by the unsupported step first.

The index costs ~59 ms for 9,750 estates, so the flag-on build warms it while the
browser is idle rather than on submit; with the flag off nothing is indexed. The applied text is a **substring** match, so it
can return more rows than the disclosed estate count — a name that prefixes
another estate, or a district name, widens it.

**Language is a row property, not a per-slot draw.** Each row is English (55%),
Chinese (30%) or mixed (15%). A mixed row is an English sentence with a Chinese
place (`cheapest flats in 何文田`), because that is the mixed style people type; it
is not a random mix of languages inside one sentence. Chinese rows use Chinese
templates and Chinese forms for every slot, and they are **written without
spaces**, the way people type: `想搵觀塘一房600萬以下`, `大埔兩房有冇`,
`近港島綫嘅西灣河`. The lexicon segments them (see §2), and the particles
(`想搵`, `有冇`, `嘅`, `預算`, `近`, `樓盤`, `附近`, `睇下`, `要`) are treated as
filler rather than reported as unknown. Colloquial grammar the lexicon does not model — `唔過`, `有冇` as a
negation — remains the gap the model is meant to close. An approximator such
as `左右` is not used, because it would contradict a closed bound
(`600萬以下左右`). Chinese rows contain **no spaces**, because that is how they
are typed: the templates keep placeholders apart only while the sentence is
assembled, and a zh row is joined before it is written. A Chinese row never
contains an English place or city. Families with no Chinese
template — abbreviations — are English-only, and mixed requires a place slot.
`room`/`rooms` outnumber `bed` forms about 1.46:1 (708 vs 485 rows at 6,000),
because that is the word people use.

English place labels that are also direction words are not planted: `North` is
both a district and a direction, and someone typing it in English means the
direction. The Chinese form (`新界北`) is still generated.

23 of the 60 district labels are joined names — `Yau Yat Chuen / Shek Kip Mei`,
`Diamond Hill / San Po Kong / Ngau Chi Wan`. Nobody types the slash form, so the
dataset plants the components (which already exist as aliases) and the chip shows
the component the user typed. A joined label is still indexed as a whole, but a
longer phrase resolves **at most one** component: `takePlace` scans windows
longest-first, so `Diamond Hill / San Po Kong / Ngau Chi Wan` yields
`San Po Kong` (eight normalised words, past the cap), while the six-word
`Kwun Tong / Lam Tin / Yau Tong` now resolves its district in full. That is the
six-word window, not a promise.

The chip shows the component the user typed, but the **filter is the whole
district**: estates carry no area field below district, and the joined districts
cover 5,524 of 9,750 estates (57%). The interpretation therefore names the scope,
`石硤尾 · district 又一村 / 石硤尾`, so the result set is never narrower than the
text promises. When the component and the district are the same word (`中上環`),
the suffix is omitted.

Chinese is written without spaces, so before parsing the lexicon segments a run
of Han characters against known terms: place labels, MTR line names, sort words,
net words, unsupported concepts, age and size words, plus the estate names the
dashboard has loaded. Characters it cannot segment accumulate into a chunk and are
reported; a numeral run is split whenever it looks like a price or a size, even
inside a longer unknown word. `大埔兩房600萬以下` therefore parses as three slots, and `想搵大埔兩房`
applies the place and bedrooms, treating `想搵` as filler rather than an
unknown word.

Chinese is part of v1, not deferred to the model: prices accept Arabic or
Chinese numerals (`六百萬`, `1.5萬`) with `以下`/`以上`/`至` ranges, a bare `600萬`
is disclosed as incomplete rather than assumed to be a ceiling, line names accept
both `綫` and `線`, and directions are written region-first (`港島東`). A direction
that spans several subregions asks instead of picking one.

A place is resolved by `gazetteer.ts` (abbreviations, curated direction cells,
typo tolerance with a margin test). Ambiguity returns candidates and applies no
location; clicking a hint rewrites the URL, so the result stays a single
shareable query.

Result states: **applied**, **ambiguous** (ask + hints), **refused** (out of
scope, current results untouched), **unresolved** (nothing applied, with
`Ignored:` / `Unrecognised:` disclosure).

Every submit **replaces** the spec. One utterance is one query; a previous
sentence cannot silently narrow the next one.

## 3. Flat size: the vocabulary and where the numbers come from

The dashboard stores `latest_net_area` — the **net area of the latest
transaction** (HKP net area; not RVD saleable area, see
`docs/data-dictionary.md`). Three bands are supported, all applied as **marked
defaults** — the UI shows `Area 400–700 ft² (default)`; the chip clears the band
and the exact range can be edited in the Filters panel:

| Phrase | Band | Slot values |
|---|---|---|
| `small`, `compact`, `tiny`, `small size` | small | `maxNetArea = 400` |
| `middle`, `medium` (+ `size`, `sized`), `mid size`/`sized`, `中型單位` | middle | `minNetArea = 400`, `maxNetArea = 700` |
| `large`, `big`, `spacious`, `large size`, `大單位` | large | `minNetArea = 700` |

`細單位` maps to small. Chinese size words only match next to `單位`, so a bare
`大` cannot swallow `大埔`.

A bare number is its own **decade band**, because that is what people mean:
`500 sq ft` and `500呎` are 500–599 ft², and `50平方米` is 50–59 m²
(538–635 ft²). The width follows the number's precision — `550呎` is 550–559 —
and the band is applied, not disclosed as incomplete.

### Hints move a band without retyping

A default is only honest if it can be corrected. While a band is applied, the
parser also offers neighbouring bands as hint buttons, each carrying the rest of
the sentence:

| Applied | Hints |
|---|---|
| small | ≤ 300, 300–450 |
| middle | 300–500, 500–700, 700–900 |
| large | 700–900, 900–1200 |

Clicking one replaces just the area filter and rewrites the URL; the
`Interpreted as` line then shows the chosen band without `(default)`. A chosen
band survives answering a pending place question, and a band choice leaves the
place question open.

`mid` is only a size word next to `size`/`sized`: a bare `mid` would otherwise
eat the district `Mid-Levels Central`, applying an area filter instead.

### Why 400 and 700

They are quantiles of the snapshot, not architectural definitions. Over the
9,750 estates (6,324 with a usable area; 3,426 unusable — missing or
non-positive):

| Quantile | 10% | 25% | 50% | 75% | 90% |
|---|---|---|---|---|---|
| ft² | 295 | 382 | 533 | 734 | 1,138 |

The bands were set at roughly the 25th and 75th percentiles, rounded to round
numbers. The result splits estates with a known area roughly 28 / 44 / 28:

| Band | Estates | Share of known areas |
|---|---|---|
| small, ≤ 400 ft² | 1,779 | 28.1% |
| middle, 400–700 ft² | 2,787 | 44.1% |
| large, ≥ 700 ft² | 1,758 | 27.8% |

That balance is the design intent: a vague word should select a recognisable
slice of the market, not a sliver or almost everything.

### What the bands deliberately do not do

- **They are absolute, not district-relative.** 700 ft² is a large flat in Tseung
  Kwan O and ordinary in Mid-Levels. A district-relative definition would need a
  per-district median and would make the same sentence mean different things in
  different places — harder to explain, and worse for a shareable URL.
- **Intensity is not honoured.** `very big` applies the large band and reports
  `Unrecognised: very`; `super large size mansion` applies large and reports
  `super`, `mansion`; `huge` alone is unresolved. The parser never claims to
  understand an intensity word it has no band for.
- **`mansion` is not a size.** In Hong Kong English it usually names a residential
  block, and 豪宅 is a market segment, not an area.
- **Estates without a usable area are excluded** while the filter is active.
  Since 35% of estates have no usable latest area, a size filter narrows the
  result set by construction; that is why the band is always visible as a default.

### Proposed intensity scale (not implemented)

Hints already let a user move between the three bands. What remains a
**proposal** is giving intensity words their own defaults, on a five-band scale
derived from the same distribution and applied with the same default marking:

| Phrase | Band | Estates (of 6,324) |
|---|---|---|
| `tiny` | ≤ 300 ft² | 679 (10.7%) |
| `small` | 300–450 ft² | 1,630 (25.8%) |
| `middle` / `medium` | 450–700 ft² | 2,257 (35.7%) |
| `large` | 700–1,000 ft² | 919 (14.5%) |
| `huge` / `super large` | > 1,000 ft² | 839 (13.3%) |

This is a proposal, not shipped behaviour. It is only worth adding together with
hints for the neighbouring bands, so a user who disagrees with the default can
move one step without typing numbers. Without hints, more bands mostly add more
ways to be subtly wrong.

## 4. Three kinds of ambiguity, three mechanisms

Conflating these is what makes NL filters feel like guessing:

| Kind | Example | Mechanism |
|---|---|---|
| abbreviation collision | `KT` | curated candidate set, surfaced as a hint — never scored |
| vague term | `middle size` | curated band applied as a marked default |
| incomplete modifier | `east` | curated direction cell; needs a region, then a subregion |

A vague term is allowed to apply a default because the default is **visible and
reversible**. An ambiguous place is never defaulted, because there is no honest
default between two real places.

## 5. What the model will and will not do

The student is a small encoder fine-tuned to emit the **same filter schema** —
`region/subregion/district`, price and area ranges, bedrooms, MTR line, school
net, sort. It does not have a vocabulary of its own:

- it cannot invent a "mansion" concept, only choose numbers;
- it is offered only the slots the lexicon abstained on (`huge`, an unseen
  phrase, an unusual word order);
- the lexicon's parse is never the label it is trained on.

## 6. Dataset plan and "enough labels"

The hard question is not volume — rules can generate utterances cheaply — but
whether the labels are trustworthy. The plan separates the two:

| Component | Role |
|---|---|
| Slot schema + dimension values | defines the **label space**; must match production |
| Gazetteer + curated vocabulary | generates slot values and synthetic sentences |
| Matcher's margin / difficulty | **sampler**: picks rows worth teacher time |
| Matcher's parse output | **never a label** — it is the baseline to beat |
| Closed-world absences (`shenzhen` is not in HK) | may label REFUSE/ABSTAIN negatives |
| Teacher (3B CPU first, 7B GPU if needed) | labels the positive and ambiguous rows |

### Candidate generation

`scripts/build_nl_dataset.py` produces the inputs: 16 weighted families (place,
place+bed, place+bed+price, line, net, sort, direction, abbreviation,
out-of-scope, unsupported…), each with 3–5 whole-sentence templates and value
pools drawn from `geo.json` and `gazetteer.json`, plus hardened pools for
bedrooms, sizes, prices, sorts, building age, directions and unsupported terms
defined in the script itself. It uses no model and no network.

- **Least-used sampling per planted value.** "2 bed", "2 rooms" and `兩房`
  are one coverage cell, so a value with more spellings does not get more rows.
- **Co-occurrence from the mart.** A line or net is paired only with subregions
  that actually contain it (read-only, `mode=ro`), so the bulk avoids sentences
  like "South Island Line in Tung Chung". The constraint is **subregion-level**,
  so a district inside a served subregion can still be wrong (Tung Chung Line
  "in Discovery Bay"). A line or net name the mart cannot place is dropped from
  the pool and listed in `--report`, never silently paired with anything. (The
  mart itself has odd pairings — net "Tai Po" appears in one Yuen Long estate —
  and those are kept, because the dataset mirrors the data. The same applies to
  lines: the mart really does place the Tsuen Wan Line in Yuen Long and the East
  Rail Line in Causeway Bay, so those rows are generated.)
- **Consistency.** A district always carries its subregion and region; area and
  price ranges are ordered; one location per row.

- **Building age.** `new` is a build age, not a transaction date: `newest` and `最新` stay sort
words, while `new` / `新樓` set `maxBuildingAge = 5`, marked `(default)` in the
same way as a vague size. The age is a real five years (milliseconds/365.25, the
same arithmetic as the mart), not a calendar-year bucket, so a 5-year-11-month
estate does not pass a 5-year chip. Estates with no `first_op_date` are excluded
(~9% of the snapshot): an unknown build year cannot be known to be recent. Age
matching runs **after** estate and place, so `New Territories` and estate names
containing "new" are consumed first. `新盤` is primary-market wording — the data has no
launch or first-sale flag — so it is disclosed rather than mapped onto age.

- **Planted values are diagnostics, not labels.** Each row records `planted`, a
  coarse `expect` (`applied`, `ambiguous`, `ignored`, `refused`), and the row
  `lang` (`en`, `zh`, `mixed`). The teacher's
  label is produced independently; `planted` is used for coverage gates and
  per-slot recall checks. An absent bound is the empty string, not null, so
  `maxPrice: ""` means "no upper bound".

The mart is the only non-artifact input, and it lives under gitignored `data/`.
A checkout without it **refuses to run** rather than silently pairing lines and
nets at random; `--no-correlation` generates anyway and marks the report
`correlation: off`. Uncorrelated output is for smoke tests only, never labels.

A 6,000-row run yields 6,000 unique texts (no duplicates): 54.5% English, 30.6%
Chinese, 14.9% mixed; 50–61 rows per MTR line, 30–43 per school-net name, 92–99
per sort key, roughly 60–80 per place scope, 531–553 per bedroom value, 215 rows
carrying a building age, and 877 area rows (139 of them in 呎 or 平方米), with
every one of the 78 scopes present. 45.5% of rows contain Chinese: every Chinese
row, plus every mixed row, because each mixed row carries a Chinese place.

The candidate mix is deliberately place-heavy: the place-carrying families carry
0.83 of the sampling weight, but **92.1% of emitted rows** carry a location
(5,527 of 6,000; 88.0% at 1,000 rows). The gap is dedupe and the abbreviation
family, which also plants a place: families with more distinct texts survive
dedupe better. Quote the measured figure, not 0.83. This is realistic for a
property query but **not** the shape the training set needs, so the "no slot in
more than 55% of rows" gate below must be met by down-sampling, not inherited
from this generator.

Against the generated text, the lexicon reproduces **every planted slot on all
5,833 rows that carry one** (100% per field: place, bedrooms, price, area, line,
net, sort, age). That is the baseline the model has to beat, measured on this
generator's text rather than on real users, and it is deliberately strong: the
generator no longer plants English direction-word place labels (the parser still
resolves them as directions) and the parser was fixed where it genuinely failed.
Read the number as a yardstick for this generator, not as real-user accuracy.

### Volume gates (all must hold before training)

- ≥ 3,000 training rows after filtering, ≥ 300 dev rows;
- every schema dimension covered by ≥ 150 rows; every enum value by ≥ 25;
- ≥ 4 paraphrase templates per slot value, so the student cannot key on one
  phrasing;
- no single slot present in more than 55% of rows (a degenerate set teaches
  "always emit bedrooms");
- duplicates and near-duplicates below 2%.

### Quality gates

- **Teacher/human audit.** A human labels 150 random rows blind; whole-query
  exact match between teacher and human must be ≥ 95%, or the teacher is not
  trustworthy enough to distil.
- **Abstain/refuse slice.** ~80 rows that are in-domain but unfilterable
  (`sea view`, `quiet`, `near MTR`), out-of-scope places, and nonsense. Teachers
  are bad at abstaining, so this is measured separately (≥ 90% agreement) rather
  than assumed.
- **Self-consistency.** Two greedy samples must be identical; rows whose sampled
  answers disagree are dropped or escalated to the human slice.
- **Coverage diagnostics.** Because the generator knows which slot values it
  planted, per-slot recall of those phrases in the teacher's output is checked.
  This is a diagnostic, not a label: it catches a teacher silently dropping a
  constraint.
- **Contradiction check.** No row may carry mutually exclusive labels
  (e.g. `minNetArea > maxNetArea`, a district outside its subregion).

### What the audit measured

**Human labels.** 91 rows were labelled blind — 60 from the random block and
31 from the abstain block — against the conventions above. The human and the
generator agree on **91 of 91** rows: the sentences say what the generator
intended, within the conventions we had to pin down first (under/below is an
upper bound, a district component is typed as written, a place is a filter so
the row is `applied`, and a bare compass word is `ambiguous` while `南區` is not).
With no disagreements the rule of three bounds the error rate at **5.0%** on the
random slice (3/60) and **9.7%** on abstain (3/31), which meets the ≥95% and
≥90% gates.

Two limits belong with that number. The first batch of 20 exposed five
conventions that were then fixed, so this measures a human reading the sentences
*under the final rules*, not an unguided reading. And the sample is 91, not the
150 + 80 originally planned: "no observed error in 60" is what the gate needs,
not a precise 95%.

**Teacher.** The local 4B (`qwen3.5:4b` via Ollama, 4-bit, ~5 s/row) was tested
on the same rows. The interface matters far more than the wording: it copies
**spans** (`place: "Sai Kung"`, `maxPrice: "under 3m"`) and the harness decides
everything else deterministically — `kind` is derived (refused → ambiguous →
applied if any slot → ignored-only), places resolve against the gazetteer, and
prices, areas, bands and bound roles are normalised by rule. Asking the same
model for a finished JSON spec scored **62.6%**; the span interface scored
**97.8%** with no change of weights.

| run | rows | overall | random | abstain |
|---|---|---|---|---|
| tuned 91 (prompt chosen on these) | 91 | 97.8% | 96.7% | 100% |
| **fresh 45, never used for tuning** | 45 | **93.3%** | **90.0%** | **100%** |

The fresh number is the claim; the tuned one only shows the prompt had headroom.
All three fresh failures are **term spotting**, not judgement: `800 sq ft`
missed entirely, the partial name `south island` not recognised as a line, and
`葵涌東涌線` — a place and a line in one unspaced token — answered `ambiguous`.
Judgement is solved: `kind`, out-of-scope refusal and abstention were right on
every fresh row.

The conclusion is architectural, not parametric. Knowing that `東涌線` inside
`葵涌東涌線` names a line is a gazetteer lookup; a bigger model would pay 10–20 h
per pass and still lose that row. **The term spotter should hand the model
candidate spans, and the model should decide which of them the sentence uses.**
That does not break the "the lexicon's parse is never the label" rule: the
spotter proposes spans, the model chooses, the normaliser assigns values.

Two rules keep this comparison honest, and both are cheap to state and easy to
break: exemplars in the prompt must come from rows **outside** the audit sample,
and the tuned and fresh numbers are always reported together.

### Run log: what actually moved the number

The teacher was tuned over nine versions on the 91 rows. The pattern is the
point: **every gain came from changing what the model is asked to output, never
from rewording the instruction.** Recording it here because the sequence is the
evidence for the design, not the final score.

| version | what changed | overall | random | abstain |
|---|---|---|---|---|
| v1 | one JSON spec, free-form fields | 62.6% | 61.7% | 64.5% |
| v2 | gazetteer rendered as `en / zh (level)` lines | 26.4% | — | — |
| v3 | gazetteer as one flat name list + abbreviations | 56.0% | 55.0% | 58.1% |
| v5 | **spans** instead of values; model flags `kind` | 65.9% | 61.7% | 74.2% |
| v6 | **spans only**; `kind` derived by the harness | 83.5% | 81.7% | 87.1% |
| v8 | + 5 exemplars, none from the audit | 92.3% | 95.0% | 87.1% |
| v9 | + 3 exemplars for `newest`, `near mtr`, opaque names | 97.8% | 96.7% | 100% |
| v10 | + bound-role rule in the normaliser (no model change) | 100% | 100% | 100% |
| **fresh 45** | same prompt and harness, unseen rows | **93.3%** | **90.0%** | **100%** |

Failures the harness fixed, and what each one taught:

- **v2 → 26.4%**: a model asked to copy a place echoes the *whole* gazetteer line
  (`"Ma Wan / 馬灣"`). Any list handed to a model must contain only the string it
  should copy.
- **v5 → 65.9%**: asked whether the sentence was "only a compass direction", it
  said yes for `Eastern`, `東涌` and `港島西` — the compass word is *inside* the
  place name. A rule the lexicon already encodes should never be re-asked of the
  model.
- **v6 → 83.5%**: deriving `kind` removed a whole error class. `kind` is a
  consequence of the parse, not a prediction.
- **v9 residual**: `under 3m` written to `minPrice`. A surface word decides that
  bound, so the normaliser decides it; the model's job is to find the span.
- **fresh 45 residual**: all three are term spotting — `800 sq ft` missed,
  `south island` not recognised, `葵涌東涌線` split into a place and a line. No
  amount of prompting fixed any of them, which is why the next step is the
  candidate channel rather than a bigger teacher.

The harness that produced these numbers is a local script (it reads
`data/label/labels-done.csv`, `data/nl-label-key.json` and
`data/nl/candidates.jsonl`, all gitignored). It moves into `scripts/` with the
candidate-channel phase so the figures are reproducible from a checkout plus the
local data.

### Two district labels that no speaker produces

`geo.json` is a faithful copy of HKP's hierarchy, so two of its 60 district
labels are administrative names rather than places people name:

| District | Estates | What a speaker says instead |
|---|---|---|
| `201006` 將軍澳市中心 | 20 of the 63 in 將軍澳 | `將軍澳` (subregion `2010`) |
| `301502` 新界北 | the 44 North-district estates outside 上水/粉嶺 | `北區` (subregion `3015`) |

The parser keeps both names exact: typing `將軍澳市中心` applies the narrower
district filter, because the source data is the authority and the precision is
real (20 estates, not 63). For **labelling and teacher scoring**, the parent
subregion is an accepted alternative, and the district an accepted alternative
for the parent. Both directions are tolerated:

| Typed | Applies | Also accepted |
|---|---|---|
| `將軍澳市中心` | district `201006` | subregion `2010` |
| `新界北` | district `301502` | subregion `3015` |

Every other district stays an exact match. 3,878 of the 6,000 candidates plant a
district, so a blanket "the parent is fine" rule would let a teacher collapse
any district to its subregion and score 100% while returning the wrong filter.
Only 273 candidates (4.5%) fall on the two tolerated pairs.

The same rule does *not* extend to compass words. A bare direction (`south
side`, `west side`, `東`, `想搵北`) is still `ambiguous`, because no area is
named; a place whose name contains a compass word (`南區`, `港島西`, `新界北`)
is a place.

### Teacher selection (two stages)

The teacher is not fine-tuned; it only labels. So the cheap question is "which
teacher agrees with a human", measured directly, not inferred from student
scores.

Timing estimates below assume **60–90 output tokens per row** (a JSON spec with a
few slots) and are rough; prompt prefill is extra. Measure the first real batch
before trusting any of them.

**Stage 1 — small model on the development Mac, CPU only.** A 3B instruct model
at 4-bit (`~2–5 tok/s` decode) labels the audit slices only: 150 random rows plus
the ~80-row abstain/refuse slice. At 230 rows that is roughly **1–3 hours** of
laptop time, no GPU. It doubles as the "is a bigger teacher even necessary?"
control. The CPU run is audit-only; a CPU bulk pass would take roughly **17–62
hours**.

**Stage 2 — 7B on the GPU box (RTX 3060 8 GB), if Stage 1 falls short.** Q4_K_M
is about **4.7 GB of weights plus ~0.5 GB of KV cache** for a GQA 7B at 4k
context, which fits in 8 GB with headroom. A non-GQA 7B is much tighter (~2 GB of
4k KV on top of the weights) and may not fit once runtime and context overhead
are included; prefer a GQA model or a shorter context. At ~25 tok/s a 5,000-row
bulk pass is about **5 hours**, or 10 with two samples.

Decision thresholds, applied to the same 150 human-labelled rows:

| Stage 1 agreement | Outcome |
|---|---|
| ≥ 95% | labels are good enough. The **same 3B model, run on the GPU box**, does the 5,000-row bulk pass; the Stage 1 CPU run is audit-only |
| 90–94% | escalate to the 7B teacher; re-audit before any bulk run |
| < 90% | neither teacher is trustworthy: fix the prompt/exemplars, or use a cloud model for the one-off labelling run |

The thresholds apply to the 150 random rows only. The **abstain/refuse slice
keeps its own ≥ 90% gate**, and a teacher that scores ≥ 95% on the 150 rows but
fails that slice is not eligible: a model that cannot refuse `sea view` will
teach the student to invent a filter for it.

Rules that make the comparison meaningful:

- identical prompt, JSON schema and few-shot exemplars for every teacher, so the
  variable is model capacity, not prompt craft;
- record the model name, version, quantisation and prompt hash in the dataset
  metadata — cloud and local models change under the same name;
- comparing two teachers **end to end** (train one student per teacher, same
  holdout) is a tie-break only, for the 90–94% band. Below that, training is not
  worth the hours, and above it there is nothing to distinguish.

### Human checkpoints

1. **Before Stage 1:** approve the dataset spec, a 50-row sample, and
   **human-label the 150 random rows and the ~80 abstain/refuse rows blind**.
   The teacher comparison has nothing to compare against otherwise, and doing it
   after seeing teacher output would bias the audit.
2. **After bulk labelling:** review the bulk labels and the full disagreement
   slice. Sign-off recorded on the issue; training does not start without it.
3. **Before shipping:** review the P5 metrics against the kill criterion, and the
   model card. The toggle ships only after that approval.

### Kill criterion

The student must beat `rules + lexicon` by **≥ 8 whole-query EM points** on the
150-item hand-written holdout. Below that, it does not ship, and the result is
written up with both standalone EM and recovery rate on lexicon-abstained
inputs. The holdout is human-labelled and never used for training.

An 8-point gap sits near the noise floor at n = 150 (roughly ±7 points at 95%),
so the comparison is **paired**: same items, same labels, McNemar's test on the
rows where the two systems disagree. If the result is to be published rather
than only used as a gate, grow the holdout to 300–400 before labelling it — after
seeing the numbers is too late.

## 7. Known gaps and follow-ups

- `huge` and `豪宅` are unresolved rather than mapped to a band; `super large`
  applies the large band and reports `super` as unrecognised (see the
  intensity-scale proposal in §3).
- `school net N` sets the net **name**, because the filter is name-based and
  several nets share one; it therefore covers every net with that name and the UI
  says so.
- **The spec is target-agnostic; application is not.** Estate search applies only
  the static building attributes. Bedrooms, price, area and net-ft slots belong
  to the Units view, where they filter flat rows and price slots apply to the
  comparable reference price, so the estate view routes such a sentence instead
  of turning it back into a latest-sale proxy.
  `specToState` maps the estate subset and `specToUnitFilters` the unit
  subset, which is why one parser and one student serve both grains. `most
  active` is estate-only; Units discloses that it sorted by latest sale instead.
- `shatn` resolves to the Sha Tin **district** (`301702`, with subregion `3017`
  filled in) while exact `Sha Tin` stops at the subregion `3017`; related rivals
  are excluded from the margin set, which is what produces the district.
- Place hints are capped at four and listed in gazetteer order, not ranked by
  distance. Size hints are not capped.
- **Neighbourhoods and station names are aliases, not new districts.** `葵芳`
  and `荔景` map to Kwai Chung (`301201`); `堅尼地城` maps to Hong Kong West
  (`100102`); `半山` spans Mid-Levels Central and West and asks with hints.
  `奧運站` resolves to the Olympic district (`200505`); a subregion base such as
  `沙田站` resolves to the subregion. Because estates carry no sub-district
  field, a neighbourhood filters the whole district; curated sub-area aliases
  are recorded in `geo.json` as `neighbourhoodAliases`, and the applied slot
  says `葵芳 · within Kwai Chung district` rather than presenting the district
  as the typed place. The English district
  label `North` is shadowed by the direction word, so that district is reached
  as `新界北` or `North District`. A named station with
  `近`/`near` is disclosed because the snapshot records MTR **line** membership,
  not station distance. One place applies per sentence: additional place terms
  are consumed and reported as ignored, not silently applied or dropped.
- **`近地鐵` with no line is disclosed as ignored**, but the data supports a
  filter: `estate_mtr_lines` records at least one nearby line for 1,773 of the
  9,750 estates (18%). The MTR control is already a single select bound to
  `mtrLine` and the `mtr` URL param, so "any line" is one extra option and one
  branch in `matchesFilters`, not a second field. Do this before bulk training:
  the 52 candidates that mention near-MTR need the slot planted, or the student
  never learns the most common HK search phrase.
- **Facilities have data but no filter.** `facilities` holds nine types
  (clubhouse, pool, kids, sports, entertainment, catering, health & beauty,
  recreational area, mall) with 4,268 estate links, and none of it is exposed in
  the panel, the lexicon or the dataset. `flats with pool in 沙田` is answerable
  today (734 estates have a pool). The unsupported vocabulary deliberately avoids
  these words so the dataset does not teach the model to discard filterable
  concepts.
- **The teacher needs candidate spans, not more parameters.** Nine prompt
  versions plateaued at the same residue: term spotting in unspaced Chinese
  (`葵涌東涌線`), partial line names (`south island`) and a missed area phrase.
  The fix is to run the deterministic spotter first and pass its candidate spans
  to the model, which then decides which the sentence uses. Scale the teacher
  only if that still leaves gaps.
- **Per-ft² price is parsed; per-square-metre is not.** `under 15k per sq ft`,
  `psf` and `每呎`/`每平方呎`/`呎價` set the net-ft price filter, matched
  **before** the absolute-price rule so `15k` cannot become a sale ceiling. A
  bare rate (`15k per sq ft`, `每呎一萬五`) is disclosed without a direction,
  like a bare `600萬`. `每平方米` / `per sq m` is disclosed as unsupported
  rather than converted, because the panel field is HK$/ft² and a silent unit
  change is worse than a miss.
- **Rent is disclosed, not applied.** `租金2萬以下` used to set a 20,000 sale
  ceiling, the one false filter the probe found. The filters are sale-only, so a
  rent budget is reported and never applied: `租金`, `月租`, `租價`, `租賃`,
  `出租`, `承租`, `租盤`, `租樓`, `租屋`, bare `租` and the English
  `rent`/`rental`/`for rent`/`lease` all consume the amount and disclose. A
  `租約` followed by a sub-million amount is a tenancy budget too (`租約2萬以下`),
  while `租約 600萬以下` stays a sale price. A real rent mode needs its own filter
  and a separate price scale.
- **Parking (`車位`, `parking`) is not in the facility list**, so it is
  unfilterable rather than unfiltered: there is no column to filter on. A row
  naming it stays `applied` on whatever else it names, with `Ignored: parking`
  disclosed — refusing would empty the page over a concept the data cannot
  express.

## 8. Files and commands

| Path | What |
|---|---|
| `frontend/src/lib/lexicon.ts` | sentence → query spec |
| `frontend/src/lib/gazetteer.ts` / `.json` | place resolution and curated vocabulary |
| `frontend/src/lib/geo.ts` / `.json` | region → subregion → district model |
| `frontend/src/components/EstateSearch.tsx` | the input, disclosure rows and hints |
| `scripts/build_gazetteer.py`, `scripts/build_geo.py` | regenerate the artifacts |
| `scripts/build_nl_dataset.py` | generate the NL candidate rows |
| `make gazetteer-check`, `make geo-check` | fail on artifact drift |
| `make nl-dataset` | 6,000 candidates + coverage report + 50-row sample |
| `frontend/README.md` | user-facing behaviour and the feature flag |
