# Security Policy

## Supported versions

This repository has no versioned release or formal long-term support policy. Security fixes should be based on the latest code on the `main` branch.

## Reporting a vulnerability

Please do not publish credentials, personal information, or actionable vulnerability details in a public issue. Use GitHub's private vulnerability reporting feature if it is enabled for this repository. Otherwise, contact the maintainer through a private channel.

**Security contact placeholder:** `security@example.com` is not a monitored project address. Replace it with a monitored contact before advertising a dedicated security email.

Include the affected component and version/commit, the impact you observed, and enough detail to reproduce the issue safely in an authorized environment. Avoid testing against systems or data you do not own or have permission to assess. Please allow the maintainer reasonable time to investigate and coordinate a fix before public disclosure.

## Known security limitations

- The AI API has no built-in user authentication or distributed rate limiting. A publicly reachable deployment can be used to consume its configured provider quota.
- Prompts are untrusted input. The system instruction describes intended boundaries but cannot guarantee that an AI provider will follow them.
- Chat messages and any attached images are forwarded to the configured AI provider. Review the provider's data practices before sending sensitive information.
- Chat history is stored in browser `localStorage`, without server-side access control or cross-device synchronization.
- Frontend libraries and fonts are loaded from external CDNs; their availability and integrity depend partly on those providers.
- This project has not undergone an independent security audit. Passing the repository's tests or dependency audit is not a guarantee of security.

For general usage questions or non-sensitive bugs, use the repository's public issue tracker.
