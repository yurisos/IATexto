---
label: "02 · Text preparation"
kicker: "Step 02"
keywords: "cleaning links urls hashtags mentions e-mail underscore emojis emoji as content skin tone segmentation paragraph sliding window sentences documents segments language multilingual unit of analysis overlap step stride line break length adjustment minimum maximum target merge split exclude excluded passages numbers symbols alceste iramuteq occurrences UCE text segment pre-segmented corpus"
---

Defines the language of the corpus, what is removed in cleaning and the unit of analysis (**document**), which can be the whole text, each paragraph or windows of N sentences, depending on the settings. Each document keeps the link to its source text and inherits its variables. The decisions of this step affect the vocabulary and the semantic representation of [Step 05](05-representacao-semantica.md).

## Cleaning

| Control | What is removed |
| --- | --- |
| links | `http(s)://` and `www.` addresses |
| #hashtags | the whole hashtag (`#` at the start of the word, followed by letters) |
| @mentions | profiles (`@name`) and e-mail addresses |
| underscores | `_` is replaced by a space |
| Emojis | removed (default) or treated as content |

The text displayed remains the original. A text or sentence that is empty after cleaning generates no document and goes into the list of excluded passages.

When treated as content, emojis are handled as vocabulary terms. Skin tone variations of the same emoji are occurrences of the same term, and the stopword and lexical normalization corrections apply to them as well. SBERT models do not recognize every emoji, and Step 05 reports the proportion that is not recognized.

## Document

| Line break | Sliding window | Document |
| --- | --- | --- |
| ignore or end of sentence | off | the whole text |
| end of paragraph | off | each paragraph (line) |
| ignore or end of sentence | on | N consecutive sentences |
| end of paragraph | on | N consecutive sentences, within each paragraph |

The sliding window is defined by its size (sentences per document) and its step (sentences advanced at each document), and a step smaller than the size produces overlap. The sentence is recognized by the punctuation rules of the language, and each document inherits the variables of its source text.

## Line break

In the advanced settings:

- **Ignore**: the break is treated as a space.
- **End of sentence** (default): each line ends a sentence and the window can bring neighboring lines together.
- **End of paragraph**: no window or merge crosses the boundary between lines.

## Sentence length adjustment

With the window on, each sentence is measured in word occurrences of the cleaned text, without counting numbers and punctuation. The defaults are minimum 3, target 30 and maximum 60.

- **Below the minimum**: merge into the previous sentence (default), exclude or keep.
- **Above the maximum**: split near the target (default), preferably at a semicolon or colon and, next, at a comma, exclude or keep.

An excluded long sentence works as a boundary, so the window does not join what comes before and after it. An excluded short sentence is just removed, without interrupting the window. Passages with neither letters nor digits after cleaning are always excluded and do not interrupt the window either.

## Excluded passages

Excluded passages appear struck through in the preview, with the reason in the help tooltip. After the run, the number of excluded passages, in the **Distribution** tab, opens the list with text, passage, reason and occurrences, which can be downloaded as `.xlsx` or CSV. After Step 03, the spreadsheet also includes the documents excluded for lack of vocabulary. The methodological report describes each exclusion rule and its weight.

## Corpus language

The language defines the recognition of sentences, the stopword lists, the lemmatizers and the stemming rules of [Step 03](03-pre-processamento.md). There are 82 languages, which exclude those that do not separate words with spaces, such as Chinese, Japanese, Thai and Tibetan. In a multilingual corpus, the language of each text is given by the linguistic variable of [Step 01](01-banco-de-dados.md).

> Changing the cleaning or the segmentation invalidates the following steps.
