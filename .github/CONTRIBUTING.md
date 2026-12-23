# Contributing to Stremio Premium

Thank you for your interest in contributing to **Stremio Premium**! We welcome contributions from everyone. Please take a moment to review these guidelines to help us maintain a healthy and productive community.

## How Can I Contribute?

### 1. Reporting Bugs

- Search for existing issues before opening a new one.
- If you find a relevant issue, add your comments or additional information.
- When reporting a bug, please include:
  - Environment (OS, Stremio Premium version)
  - Steps to reproduce the issue
  - Expected vs. actual behavior
  - Screenshots or logs, if possible

### 2. Suggesting Enhancements

- Check the [issues](https://github.com/tr33k/stremio-premium/issues) to avoid duplicates.
- Clearly describe your suggestion.
- Explain why it would be useful.

### 3. Pull Requests

- Fork the repository and create your branch from `main`.
- Write clear, concise commit messages.
- Ensure your code follows our style guidelines (see below).
- Test your changes before submitting.
- Reference related issues in your pull request description (e.g., “Fixes #123”).

## Development Setup

```bash
git clone https://github.com/<your-username>/stremio-premium.git
cd stremio-premium
npm install
npm run dev
```

Before opening a pull request, make sure the project type-checks:

```bash
npx tsc --noEmit -p .
```

## Code Style

- TypeScript, 4-space indentation; match the style of the file you're editing.
- Use clear and descriptive names, and add comments where the *why* isn't obvious.
- Code that runs inside Stremio Web lives in `src/preload/`; Electron/main-process code lives in `src/controllers/` and `src/main.ts`.
- New features should be possible to turn off (see `src/preload/ui/settings/featureToggles.ts`).

## Process

1. Open an issue to discuss your proposal.
2. Fork and clone the repo.
3. Create your feature branch (`git checkout -b feature/AmazingFeature`).
4. Commit your changes (`git commit -m 'Add some feature'`).
5. Push to the branch (`git push origin feature/AmazingFeature`).
6. Open a pull request.

## Code of Conduct

All contributors are expected to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Questions?

If you have any questions, open a thread in [Discussions](https://github.com/tr33k/stremio-premium/discussions).

Thank you for contributing!