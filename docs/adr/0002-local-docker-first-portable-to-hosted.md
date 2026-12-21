# Run in Docker on the Host's laptop first, designed to be portable to online hosting

The standard setup is one Docker container on the Host's laptop, with Players on the local Wi-Fi reaching it through the laptop's LAN address. This avoids depending on internet at the party. Nothing in the app may assume the local network: the public address is configurable (a `BASE_URL` setting, defaulting to the detected LAN IP, and used for the Presenter Screen's QR code), and all state lives in one data volume (see ADR-0001). The same image can then run on a small VPS or a container host. The app listens on port 3000 inside the container, which compose publishes on host port 80 by default (overridable with `PORT`), so the QR code and printed addresses need no port number.

## Consequences

- Access control is per Quiz: each Quiz has its own Host password, which protects editing the Quiz and opening the Presenter Screen. Players never log in and hold only a join token.
- Live updates use Server-Sent Events plus plain HTTP POST for answers, which also work behind a typical reverse proxy.
- Operations requirement: the local installation is defined and documented through a `docker-compose.yml` and a README section. A script automates setup (build, start, print the join address) and cleanup (stop and remove containers, with removal of the data volume as an explicit, separate choice, so Quiz data isn't lost by accident).
