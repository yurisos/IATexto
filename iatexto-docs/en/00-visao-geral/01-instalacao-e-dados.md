---
label: "Installation and data"
kicker: "IATexto"
keywords: "requirements installation windows portable 7z memory ram disk download language model userdata app folder projects export import new version hf_cache torch free up space reopen project project folder"
---

## Requirements

| Item | Minimum | Recommended |
| --- | --- | --- |
| System | Windows 10 or 11, 64-bit | Windows 11 |
| Memory (RAM) | 8 GB | 16 GB |
| Free disk space | 5 GB | 6 GB or more |
| Graphics card | Not required | · |
| Internet | To download the app and the language models and, if the option is on, to check for new versions | · |

The app takes up about 1.8 GB after extraction. The SBERT models (0.5 to 1.4 GB) and Qwen3-Embedding (about 1.2 GB) are downloaded only once, on the first run of Step 05 with each one. LSA and Doc2Vec require no download.

## Installation (Windows)

IATexto is a portable app: it has no installer and writes nothing outside its own folder.

1. Download `IATexto-<version>-win-x64.7z` from www.iatexto.com.br.
2. Extract the file to a folder with write permission, such as *Documents*. In protected folders, such as *Program Files*, projects cannot be saved.
3. Open **IATexto.exe** in the extracted folder.
4. If Windows shows “Windows protected your PC”, use *More info* › *Run anyway*, because the app does not have a digital signature yet.

## Where the data is stored

Projects, downloaded models and preferences are stored in the `userdata` folder, inside the app folder, so moving or deleting the app folder moves or deletes the projects. Updating through the app itself (**Settings › Updates**) carries projects, downloaded models, GPU support and preferences over to the new version. **Export project** and **Import**, on the projects screen, transfer a project to another folder or another computer. The projects folder can be changed in **Settings**.

**Free up space**, on the projects screen, deletes the processed results of a project and keeps the corpus and the settings.

## Reopening a project

When a project is reopened, the completed steps are restored from disk, with no reprocessing. The 📁 button next to the project name opens its folder.
