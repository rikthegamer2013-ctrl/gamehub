# Put GameHub online with Oracle Cloud Always Free

Steps 1-4 and 6 happen in a web browser or on your PC. Steps 5 and 7-11 are typed **on the server**.
Replace `SERVER_IP` with your server's public IP and `YOURNAME` with the name you pick in step 4.

## 1. Account
Sign up at https://www.oracle.com/cloud/free/ . It asks for a card to verify you. Stay on the free account
(do not "upgrade to pay as you go" unless you mean to). The home region cannot be changed later, so pick one near you.

## 2. Create the server
Menu -> Compute -> Instances -> Create instance.
- Image: **Canonical Ubuntu 24.04**
- Shape: one marked **Always Free-eligible** (Ampere A1 with 1 OCPU and 6 GB is plenty; E2.1.Micro also works)
- Networking: keep "create new virtual cloud network" and make sure **Assign a public IPv4 address** is on
- SSH keys: **Generate a key pair** and download the **private key**. You cannot download it later.

"Out of capacity" for Ampere is common: try again later, or choose E2.1.Micro.
When it is running, copy the **Public IP address**.

## 3. Open the web ports in Oracle
Instance page -> the subnet link -> Security Lists -> the default list -> Add Ingress Rules:
- Source CIDR `0.0.0.0/0`, IP protocol TCP, destination port `80`
- the same again for port `443`

## 4. Free web address
Go to https://www.duckdns.org , sign in, create a name (`YOURNAME.duckdns.org`) and set its IP to `SERVER_IP`.
HTTPS needs a name like this; it does not work with a bare IP.

## 5. Connect (from your PC, in PowerShell)
Put the downloaded key at `C:\Users\Riccardo\oracle.key`, then:

```powershell
icacls C:\Users\Riccardo\oracle.key /inheritance:r /grant:r "$($env:USERNAME):R"
```
```powershell
ssh -i C:\Users\Riccardo\oracle.key ubuntu@SERVER_IP
```
Type `yes` the first time. The prompt changing to `ubuntu@...` means you are on the server.

## 6. Upload the site (from your PC, in a NEW PowerShell window)
```powershell
cd C:\Users\Riccardo\Documents\Anthropic\gamehub
```
```powershell
tar -a -c -f ..\gamehub.zip --exclude=node_modules --exclude=dist --exclude=data --exclude=.env --exclude=env.env *
```
```powershell
scp -i C:\Users\Riccardo\oracle.key ..\gamehub.zip ubuntu@SERVER_IP:
```
```powershell
scp -i C:\Users\Riccardo\oracle.key .env ubuntu@SERVER_IP:env.txt
```
The second file holds your AI key. It goes only to your own server. Player accounts are **not** copied: the online site starts empty.

## 7. Install and build (on the server)
```bash
sudo apt-get update && sudo apt-get install -y unzip curl iptables-persistent
```
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
```
```bash
unzip -o gamehub.zip -d gamehub && mv env.txt gamehub/.env && cd gamehub && npm ci && npm run build
```
```bash
sed -i 's/\r$//; /^SECURE_COOKIES=/d; /^TRUST_PROXY=/d' .env && printf '\nSECURE_COOKIES=1\nTRUST_PROXY=1\n' >> .env && chmod 600 .env
```

## 8. Keep it running (starts again after a crash or reboot)
Paste the whole block:
```bash
sudo tee /etc/systemd/system/gamehub.service > /dev/null <<'EOF'
[Unit]
Description=GameHub
After=network.target

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/gamehub
ExecStart=/usr/bin/node server/index.js
Restart=always

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now gamehub && sleep 2 && systemctl status gamehub --no-pager
```
You want to see `active (running)`.

## 9. Open the server's own firewall
Oracle's Ubuntu has a second firewall inside the machine:
```bash
sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT && sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT && sudo netfilter-persistent save
```

## 10. HTTPS with Caddy
```bash
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
```
```bash
printf 'YOURNAME.duckdns.org {\n    reverse_proxy 127.0.0.1:3001\n}\n' | sudo tee /etc/caddy/Caddyfile && sudo systemctl restart caddy
```

## 11. Done
Open `https://YOURNAME.duckdns.org`. The first load can take a minute while the certificate is made.

## Later
- **Update the site:** repeat step 6 (first two commands and the zip upload only), then on the server:
  `unzip -o gamehub.zip -d gamehub && cd gamehub && npm ci && npm run build && sudo systemctl restart gamehub`
- **See errors:** `journalctl -u gamehub -n 50 --no-pager`
- **Back up accounts and scores** (from your PC): `scp -i C:\Users\Riccardo\oracle.key ubuntu@SERVER_IP:gamehub/data/db.json .`
- **Oracle may reclaim idle free servers.** Check the email on your account now and then, and keep backups.

## Warning about the proxy browser
Anyone with an account can browse the web through your server. Abuse is traced to you and can get the Oracle
account closed. Share the site only with people you trust, or ask for the proxy browser to be switched off first.
