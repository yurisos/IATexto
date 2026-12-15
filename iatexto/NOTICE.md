# NOTICE

IATexto backend (this directory, `iatexto/`)

Copyright (C) 2024-2026 Yuri Sá Oliveira Sousa (see AUTHORS.md in the repository root)

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program (see LICENSE.md).  If not, see <https://www.gnu.org/licenses/>.

SPDX-License-Identifier: GPL-3.0-or-later

The standalone results viewer (`src/iatexto/api/static/standalone/*.js`
and `*.css`, and the `index.html` it produces inside an exported results
package) is built from `iatexto-frontend/` and is NOT covered by the GPL:
it is licensed under the PolyForm Strict License 1.0.0
(see `iatexto-frontend/LICENSE.md`). It is shipped alongside the backend
as a separate work, in aggregate (GPL-3.0, section 5).

## Third-party components

The libraries, linguistic data, fonts and models this project uses, each under
its own license, are listed in `THIRD-PARTY.md` at the repository root
(in Portuguese). Two of them are part of this directory and carry their own
notice here:

- `iatexto/steps/model/utils/chd.py` reimplements in Python the
  Descending Hierarchical Classification (Reinert method) of IRaMuTeQ
  0.8 alpha 7 (`Rscripts/CHD.R`, `chdtxt.R`, `anacor.R`).
  Origin: IRaMuTeQ, © Pierre Ratinaud. License: GPL-2.0-or-later.
  URL: http://www.iramuteq.org
- `iatexto/steps/preprocess/utils/lemma_dicts/*_dict.json` and
  `utils/stopwords/*_iramuteq.json` come from the IRaMuTeQ 0.8a7 lexicons.
  License: GPL-2.0-or-later. URL: http://www.iramuteq.org

