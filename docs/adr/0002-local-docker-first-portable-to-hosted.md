# Run in Docker on the Host's laptop first, designed to be portable to online hosting

The standard setup is one Docker container on the Host's laptop, with Players on the local Wi-Fi reaching it through the laptop's LAN address. This avoids depending on internet at the party. Nothing in the app may assume the local network: the public address is configurable (a `BASE_URL` setting, defaulting to the detected LAN IP, and used for the Presenter Screen's QR code), and all state lives in one data volume (see ADR-0001). The same image can then run on a small VPS or a container host.

## Consequences

- Access control is per Quiz: each Quiz has its own Host password, which protects editing the Quiz and opening the Presenter Screen. Players never log in and hold only a join token.
- Live updates use Server-Sent Events plus plain HTTP POST for answers, which also work behind a typical reverse proxy.
