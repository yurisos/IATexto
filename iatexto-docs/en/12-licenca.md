---
label: "License"
kicker: "About"
keywords: "license gpl polyform strict creative commons cc by-nc documentation commercial use copyright redistribution source code third party iramuteq authors additional permissions results package services"
---

IATexto has three parts, each with its own license. The **analysis engine (backend)** is free software, the **graphical interface (frontend)** is *source-available*, with the code public for reading and restricted use, and the **documentation** (this wiki) has a Creative Commons license. The full texts are in the subpages of this section.

## Summary

| Part | What it is | License |
|---|---|---|
| Analysis engine (backend) | Corpus reading, preprocessing, models, statistics and the API queried by the graphical interface | GNU GPL, version 3 or later (free software) |
| Graphical interface (frontend) | The app screens (web and desktop) and the viewer of the exported results packages | PolyForm Strict 1.0.0 (*source-available*, not *open source*) |
| Documentation | This wiki | Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0) |

The analysis engine and the graphical interface are separate programs, which communicate over HTTP. They are distributed together, but the license of one does not extend to the other.

## What is allowed

| Situation | Allowed? |
|---|---|
| Using the app for research, study, teaching or personal use | Yes |
| Using the app at a university, public research institution, nonprofit organization or government agency | Yes, whatever the source of funding |
| Publishing the figures, tables and texts generated with the app | Yes, because the license covers the software, and not the results produced with it |
| Sharing the exported results package (`.zip`) | Yes, whole and unmodified |
| Providing services using the app (consulting, methodological advice, contracted analyses) | Yes, because what is charged for is the work done, not the software |
| Selling, renting or offering the app as a product or service (including hosted), or incorporating it into a commercial product | Only with a specific license granted by the author |
| Modifying or redistributing the graphical interface, including the installation package | No |
| Using, studying, modifying and redistributing the analysis engine | Yes, under the terms of the GPL, and distributed derivatives remain under the GPL with the source code available |
| Copying, translating or adapting passages of this wiki in a class, tutorial or study material | Yes, with credit and for noncommercial purposes |
| Using passages of this wiki in material that is sold (paid course, book) | Only with the author's authorization |

## Additional permissions of the interface

In addition to PolyForm Strict, the author grants two permissions (text in the
file `iatexto-frontend/PERMISSOES-ADICIONAIS.md` of the repository):

- **Sharing the results package** (`.zip`), whole and
  unmodified, with the license notices.
- **Providing services using IATexto**, including for pay,
  provided that what is charged for is the work done, not the software. Selling,
  renting, hosting as a service or incorporating IATexto into
  a commercial product remain prohibited.

## Third-party components

IATexto uses third-party libraries, data, typefaces and models,
each with its own license, listed in the `THIRD-PARTY.md` file at the root of the
repository. Among them are the lemmatization dictionaries and the stopword
lists of **IRaMuTeQ** (© Pierre Ratinaud), distributed with the
app, and CHD, reimplemented from the IRaMuTeQ code, both under the
GNU GPL version 2 or later.

## Commercial use

Uses that these licenses and the additional permissions do not cover, in particular
selling the interface or incorporating it into a commercial product, depend on
the author's authorization, through the website [iatexto.com.br](https://iatexto.com.br).

## Full texts

- **Backend · GPL-3.0** and **Interface · PolyForm Strict**: subpages of this
  section, with the same text as the files `iatexto/LICENSE.md` and
  `iatexto-frontend/LICENSE.md` of the repository.
- **Documentation · CC BY-NC 4.0**: subpage of this section and
  [legal code](https://creativecommons.org/licenses/by-nc/4.0/legalcode).
- Overview of the three: the `LICENSE.md` file at the root of the repository. The
  copyright holder is in `AUTHORS.md`, and the funding and the
  collaborations, in `ACKNOWLEDGEMENTS.md`.
