# AI Chat to Obsidian Chat View

<img src="./assets/banner.png"/>

A Chrome extension that exports the open **ChatGPT** or **Claude** conversation as a Markdown note for [Obsidian](https://obsidian.md), formatted as a `chat` block for the **Chat View** plugin.

## Features

- Export the current ChatGPT or Claude conversation in one click
- Output is a Markdown note with a `chat` code block that Chat View renders as a conversation
- Optional YAML frontmatter (title, source URL, chat ID, export date, tags)
- Custom user and assistant names
- Save straight into your Obsidian vault folder, or download the file
- Conflict handling: create a new file or overwrite an existing one
- Loads older messages automatically in long conversations
- Light and dark popup themes

## Requirements

- Chrome or a Chromium-based browser (version 110 or newer)
- Obsidian with the [Chat View](https://community.obsidian.md/plugins/obsidian-chat-view) plugin installed (the exported note renders without it, but only as a plain code block)

## Installation

1. Download or clone this repository.
2. Open `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the project folder (the one containing `manifest.json`).
5. Pin the extension from the puzzle-piece menu.

## Contributing

Issues and pull requests are welcome. When reporting a bug, include the site (ChatGPT or Claude), the export method used, and the HTML of one affected message if possible.

This project is licensed under the MIT License. See the LICENSE file.
