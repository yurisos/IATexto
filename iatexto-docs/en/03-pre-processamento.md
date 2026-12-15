---
label: "03 · Lexical preprocessing"
kicker: "Step 03"
keywords: "stopwords ignored words lemmatization stemming terms term with symbol pol#tics tod@s standalone numbers covid19 emoji one-letter word words to preserve preview diacritics accents n-grams min_df max_df max_features vocabulary tfidf sublinear_tf cleaned text sbert doc2vec lsa svd word vectors n-simi stopwords-iso spacy universal dependencies simplemma iramuteq corrections user dictionary do not reduce discard multilingual"
---

Defines which words of the text are treated as vocabulary terms, and how: what is considered a term, the spelling normalization, the lexical normalization (lemmatization or stemming) and the stopwords. It is applied to the text cleaned by [Step 02](02-unidade-de-analise.md) and affects the lexical representation of the analysis.

## Reach of the decisions

| Result | With SBERT or Qwen3 | With Doc2Vec or LSA |
| --- | --- | --- |
| Which topics are formed | Unaffected | Affected |
| How the topics are described (characteristic vocabulary, χ², labels) | Affected | Affected |
| Lexical statistics of Step 04 | Affected | Affected |
| Co-occurrence networks and NPMI | Affected | Affected |
| Semantic map and N-Simi (term vectors) | Affected | Affected |

With SBERT or Qwen3-Embedding, clustering starts from the document text after the cleaning of Step 02, without the preprocessing of this step. With Doc2Vec or LSA, the semantic representation is learned from the processed text and uses the lexical representation of the documents, which interferes with the formation of topics by the clustering of Step 06.

## Controls

The controls are organized in four sections: **Spelling normalization** (capitalization and diacritics), **Lexical normalization** (lemmatization, stemming and custom dictionary), **Vocabulary filters** (stopwords and numbers) and **Vocabulary size**. N-grams, valid documents and TF-IDF parameters are in the advanced settings.

| Operation | What it does |
| --- | --- |
| Numbers | Removes standalone numbers (`2024`, `1º`). Digits attached to letters remain in the term (`covid19`). On by default. |
| Removal of diacritics | 'café' → 'cafe'. Off by default. |
| Lemmatization | Reduces to the canonical dictionary form: 'studies' → 'study'. On by default. |
| Stemming | Cuts suffixes by fixed rules: 'studies' → 'studi'. |
| Stopwords | Removes the words of the language lists and of the custom list to filter, except the words to preserve. |

The preview shows a passage of the corpus before and after processing, without running the step: discarded words appear struck through and normalized words underlined, with the reason in the tooltip.

In a multilingual corpus, stopwords, lemmatizer and segmenter follow the language of each text.

## Order of operations

| # | Operation |
| --- | --- |
| 1 | Cleaning and segmentation ([Step 02](02-unidade-de-analise.md)) |
| 2 | Replacement of punctuation by a space and removal of standalone numbers |
| 3 | Lowercasing |
| 4 | Lexical normalization |
| 5 | Removal of stopwords |
| 6 | Stemming |
| 7 | Removal of diacritics |

Consequences of the order:

- Stopword removal acts on the normalized term: a word on the list removes the whole group of forms with the same lemma ('go' removes 'goes', 'went', 'gone').
- In the custom list to filter, a lemma removes the whole group ('school' removes 'schools'); an original form removes only itself.
- The words to preserve are literal: preserving 'be' does not bring back 'is' or 'was'.
- The corrections of the custom dictionary define the final term and are not stemmed.

The custom lists can be imported and downloaded as `.txt` (one word per line) or `.csv` (first column).

In a multilingual corpus, the sequence is applied per language, and the results form a single vocabulary. When the same form receives different terms in different languages, the step shows the conflict; by default, the final term is the original form found in the text.

## What a term is

A term is a sequence of one or more word characters (letters and digits). Words with the symbols `*`, `#`, `@` or `&` between letters (`pol#tics`, `tod@s`) form a single term, as they were written. The other signs, such as `$`, `%`, hyphen, apostrophe, slash and period, separate words. E-mail addresses do not form terms. With emojis treated as content ([Step 02](02-unidade-de-analise.md)), each emoji is a term.

## Stopword sources

| Source | Languages | What it is |
| --- | --- | --- |
| IATexto | 28 | Closed word classes (pronouns, determiners, prepositions, conjunctions, auxiliaries and spelled-out numerals), extracted from the Universal Dependencies treebanks (de Marneffe et al., 2021). Default. |
| IRaMuTeQ | 13 | Forms treated as supplementary by IRaMuTeQ. |
| stopwords-iso | 58 | The stopwords-iso collection, which gathers lists from several published sources, with function words as well as content words. |
| spaCy | 71 | Lists from the spaCy library. |

With more than one source checked, the lists are merged. Sources with no list for the language are disabled.

A form enters the IATexto list when it is used as a closed class in at least 90% of its occurrences in the treebanks of the language. Adverbs are left out.

## Lemmatization sources

| Source | Languages | What it is |
| --- | --- | --- |
| IRaMuTeQ | 11 | IRaMuTeQ 0.8a7 dictionaries, unchanged. Default. |
| simplemma | 50 | The simplemma package. |

A single source is chosen, with no combination or automatic switching. In languages without a lemmatizer, stemming (Snowball) may be available.

### Custom dictionary

The custom dictionary overrides the chosen source, per language: each pair sets the final term of a form, which is not changed by stemming. Two targets have their own button:

- **do not reduce**: keeps the form as a term of its own, outside the group in which the lexical normalization source placed it;
- **discard** (`∅`): removes the form in that language.

The corrections can be typed or imported as CSV/TSV (columns `form` and `lemma`) or JSON (`{"form": "lemma"}`). The normalization applies a single step of the dictionary: an intermediate form that remains in the vocabulary needs its own correction.

## Vocabulary size

| Parameter | What it does |
| --- | --- |
| Minimum frequency (`min_df`) | Discards terms present in fewer documents than the value set. Default 3. |
| Maximum frequency (`max_df`) | Discards terms present in more than the set proportion of documents. Default 1.00 (no cut). |
| Maximum vocabulary size (`max_features`) | Keeps only the most frequent terms up to the limit. Default 10,000; zero turns the limit off. |

## Advanced settings

| Parameter | What it does |
| --- | --- |
| N-grams | Range of term sizes, in neighboring words (1 to 5). Default 1 to 1. |
| TF-IDF | scikit-learn parameters. Default: L2 normalization, `use_idf` and `smooth_idf` on, `sublinear_tf` off. |
| Only documents with valid vocabulary | Excludes documents with no term ([Step 04](04-estatisticas-lexicais.md)). Can only be turned off with SBERT or Qwen3-Embedding. |

N-grams are identified in the processed text, after stopword removal and lexical normalization. The coherence metrics consider only unigrams, so the n-grams in the list of a topic are left out of the measure, and the app warns when this happens. In the networks, n-grams are not linked to the words that compose them.

## References

de Marneffe, M.-C., Manning, C. D., Nivre, J., & Zeman, D. (2021). Universal
Dependencies. *Computational Linguistics*, 47(2), 255-308.
https://doi.org/10.1162/coli_a_00402
