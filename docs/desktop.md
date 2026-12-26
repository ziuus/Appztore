# Desktop Application

The Appztore desktop client is built on **Tauri v2** with **React 19**, **TypeScript**, and **Tailwind CSS**. It provides a fast, lightweight, and modern graphical interface for discovering, inspecting, and installing Linux software.

---

## 🎨 User Interface Features

### 1. Unified Search Bar
- **Keyword Search**: Type any package name (e.g. `vlc`, `neovim`, `firefox`).
- **Natural Language Intent**: Query by description (e.g., *"video editor with GPU acceleration"* or *"markdown note-taking tool"*).
- **Fast Local Indexing**: Results from cached and local binary searches appear instantaneously.

### 2. Registry Filter Tabs
Easily toggle or isolate results from specific package sources:
- **All Sources**: Merged view deduplicating identical applications across sources.
- **Pacman**: Arch Linux official binary repositories.
- **AUR**: Community packages built from source via `yay`/`paru`.
- **Flatpak**: Sandboxed applications from Flathub.
- **Snapcraft**: Snaps with canonical confinement.
- **Docker**: Containerized applications and server utilities.

### 3. Reported Package Provenance
Search cards and details show the reported registry and package identifier. A reported source or successful command syntax filter is not independent verification of package provenance, signatures, sandboxing, or command safety. The API returns `verified: false`, `audit_status: "not_performed"`, and null security score, rating and download fields when it has no evidence. Curated collections are suggestions, not measured popularity. Review the suggested package and command before choosing to install.

### 4. Real-Time Installation Telemetry
When an installation is triggered:
- An inline terminal modal opens.
- Output from `pkexec` / `pacman` / `flatpak` is streamed line-by-line using Server-Sent Events (SSE).
- Errors and warnings are highlighted automatically for quick troubleshooting.

---

## ⌨️ Desktop Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + K` / `Cmd + K` | Focus search bar |
| `Escape` | Close modals / Clear active search |
| `Ctrl + R` | Refresh registry indexes |
| `Tab` | Cycle through registry filter tabs |
