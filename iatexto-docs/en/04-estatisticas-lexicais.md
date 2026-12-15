---
label: "04 · Lexical statistics"
kicker: "Step 04"
keywords: "vocabulary frequency contingency mean tf-idf hapax original forms removed vocabulary document term sparse matrix excluded documents without valid vocabulary mark stopword preserve apply discard"
---

Presents the vocabulary resulting from [Step 03](03-pre-processamento.md) in descriptive tables, with statistics on the distribution of each term in the corpus, computed on the lexical representation of the documents (bag of words). It also presents the removed vocabulary.

## Table columns

| Metric | What it measures |
| --- | --- |
| Frequency (F) | Occurrences of the term in the corpus. |
| Contingency (N) | Documents in which the term occurs. |
| Mean TF-IDF | Mean TF-IDF of the term across all documents of the corpus, divided by the highest mean of the vocabulary, so that the term with the highest mean is worth 1. |
| Original forms | Forms of the text reduced to the term, with the occurrence count of each one. |

The table is exported in the results package of Step 08.

## Documents without vocabulary

Documents left without any term after preprocessing are excluded from the analysis, and the side summary shows how many. In the exported classified database, these documents appear with the status "Excluded (no valid vocabulary)".

With SBERT or Qwen3-Embedding, the exclusion can be turned off in the advanced settings of Step 03, since these documents are represented by the original text and can form a topic without characteristic vocabulary.

## Adjusting the lists from the tables

The tables of retained and removed vocabulary edit the lists of Step 03:

- **⊘**, in the retained vocabulary, marks the term as a stopword, with all its associated forms;
- **✓**, in the removed vocabulary, marks the form as a word to preserve.

**Apply** saves the marks to the lists of Step 03, which stays outdated until the next run; **discard** undoes the marks.
