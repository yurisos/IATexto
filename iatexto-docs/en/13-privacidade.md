---
label: "Privacy"
kicker: "About"
keywords: "privacy data protection gdpr lgpd personal data confidentiality local offline no internet network corpus interviews ethics committee irb telemetry tracking collection update download model server"
---

IATexto processes everything **on your computer**. The corpus, variables,
projects and results are never sent to any server, neither to the
application's author nor to third parties. There is no account, sign-up,
telemetry or usage data collection.

## Summary

| What | Does it leave your computer? |
|---|---|
| Corpus, texts and variables | Never |
| Projects, models, tables, charts and networks | Never, unless you export the results and share them with other people |
| Application usage (clicks, steps, time of use, errors) | Never: the application has no telemetry |
| Event records and logs | Never: they stay in the application folder |
| Download request for a language model | Only the first time you use the model |
| Download request for GPU support | Only if you turn on the GPU |
| New version check | Only if checking is turned on or when you click to check |

## Local processing

All steps run on your machine: reading the corpus, preprocessing, semantic
representations, topic modeling, statistics and networks. The analysis
engine is a local portable program that communicates only with the
interface, through an internal address of the computer itself
(`127.0.0.1`). It is not reachable over the network, not even from other
computers on the same network.

Projects are kept in the folder you choose, or in the application's
`userdata` folder. No copy is made anywhere else.

## When the application uses the internet

There are only three situations, and none of them sends any data or
information from your computer or from the corpus:

- **Language model** (Step 05, SBERT or Qwen3-Embedding): the first time a
  model is used, the application downloads it from Hugging Face
  (`huggingface.co`). After that, it is kept in the application folder.
- **GPU support**: if you turn on the GPU in Settings, the application
  downloads PyTorch from the official server (`download.pytorch.org`).
- **Updates**: the application checks the IATexto website
  (`iatexto.com.br`) or GitHub when it opens, if that option is turned on,
  and when you click to check. The new version is downloaded from GitHub
  (`github.com`) only after you confirm.

As with any download over the internet, the site that delivers the file
(Hugging Face, PyTorch, GitHub or the IATexto website) records the IP address of the connection.
GitHub also counts how many times each file was downloaded, without
identifying who downloaded it.

Links to the website and to external pages open in your browser and follow
each site's privacy policy.

## Using it offline

With the models already downloaded, IATexto works entirely without a
connection. The LSA and Doc2Vec representations download nothing, and the
application works offline from the first use. Update checking can be turned
off in Settings › Updates.

## Sensitive data

- **Results packages and reports** you export carry excerpts of the texts
  (the characteristic documents of each topic).
- **The Project log**, copied with the **Copy** button, may contain excerpts
  of the corpus quoted in warnings.
- **File protection** (password, disk encryption, backups) is that of the
  system: IATexto neither adds nor removes protection.
