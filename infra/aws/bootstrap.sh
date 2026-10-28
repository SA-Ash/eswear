#!/usr/bin/env bash
# One-time setup of a fresh Amazon Linux 2023 EC2 instance (pass as user data,
# or run once with sudo). Installs Docker + Compose, adds swap, creates /opt/eswear.
set -euxo pipefail

dnf install -y docker
systemctl enable --now docker
usermod -aG docker ec2-user

# Docker Compose v2 plugin (matches the instance's CPU: x86_64 for t3, aarch64 for t4g).
COMPOSE_VERSION=v2.39.1
mkdir -p /usr/local/lib/docker/cli-plugins
curl -fsSL "https://github.com/docker/compose/releases/download/${COMPOSE_VERSION}/docker-compose-linux-$(uname -m)" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

# 2 GB swap: headroom for image pulls and traffic spikes on a 2 GB instance.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

mkdir -p /opt/eswear
chown ec2-user:ec2-user /opt/eswear
