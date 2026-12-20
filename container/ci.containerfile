FROM ubuntu:26.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get -qq update && \
    apt-get install -y -qq --no-install-recommends \
        ca-certificates \
        curl \
        gnupg

# Node.js 26 LTS via NodeSource (replaces Ubuntu's npm/nodejs which ships Node 20).
# NodeSource uses a single "nodistro" suite, compatible with any Debian/Ubuntu release.
RUN curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | \
        gpg --dearmor -o /usr/share/keyrings/nodesource.gpg && \
    chmod 644 /usr/share/keyrings/nodesource.gpg && \
    echo "Types: deb" | tee /etc/apt/sources.list.d/nodesource.sources > /dev/null && \
    echo "URIs: https://deb.nodesource.com/node_26.x" | tee -a /etc/apt/sources.list.d/nodesource.sources > /dev/null && \
    echo "Suites: nodistro" | tee -a /etc/apt/sources.list.d/nodesource.sources > /dev/null && \
    echo "Components: main" | tee -a /etc/apt/sources.list.d/nodesource.sources > /dev/null && \
    echo "Architectures: amd64" | tee -a /etc/apt/sources.list.d/nodesource.sources > /dev/null && \
    echo "Signed-By: /usr/share/keyrings/nodesource.gpg" | tee -a /etc/apt/sources.list.d/nodesource.sources > /dev/null

RUN gpg --homedir /tmp --no-default-keyring \
        --keyring gnupg-ring:/usr/share/keyrings/mono-official-archive-keyring.gpg \
        --keyserver hkp://keyserver.ubuntu.com:80 \
        --recv-keys 3FA7E0328081BFF6A14DA29AA6A19B38D3D831EF && \
    chmod +r /usr/share/keyrings/mono-official-archive-keyring.gpg && \
    echo "deb [signed-by=/usr/share/keyrings/mono-official-archive-keyring.gpg] https://download.mono-project.com/repo/ubuntu stable-focal main" | \
    tee /etc/apt/sources.list.d/mono-official-stable.list

RUN apt-get -qq update && \
    apt-get -qq dist-upgrade && \
    apt-get install -y -qq --no-install-recommends \
        autoconf \
        autoconf-archive \
        automake \
        build-essential \
        ca-certificates-mono \
        clang-22 \
        clang-tidy-22 \
        cmake \
        curl \
        git \
        libclang-rt-22-dev \
        libtool \
        linux-libc-dev \
        llvm-22 \
        mono-devel \
        nasm \
        ninja-build \
        nodejs \
        pkg-config \
        python3 \
        python3-pip \
        tar \
        unzip \
        zip \
    && apt-get -qq clean

RUN update-alternatives --install /usr/bin/clang clang /usr/bin/clang-22 100 && \
    update-alternatives --install /usr/bin/clang++ clang++ /usr/bin/clang++-22 100

# lcov -> cobertura XML converter for the `back test` coverage report (llvm-cov export has no
# cobertura format). --break-system-packages: Ubuntu 26.04 marks the system python externally managed.
RUN pip3 install --break-system-packages lcov_cobertura
    
RUN RT_DIR=/usr/lib/llvm-22/lib/clang/22/lib && \
    mkdir -p ${RT_DIR}/x86_64-pc-linux-gnu && \
    for f in ${RT_DIR}/linux/*-x86_64.*; do \
        base=$(basename "$f" | sed 's/-x86_64//'); \
        ln -sf "$f" "${RT_DIR}/x86_64-pc-linux-gnu/${base}"; \
    done

# Playwright browsers for the `e2e test` job, baked so jobs neither download browsers nor run apt at
# runtime. RUN executes as root, so `playwright install --with-deps` calls apt-get directly (no sudo).
# The browsers are pinned to this repo's @playwright/test via package-lock.json.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# WORKDIR is required: running npm in / triggers arborist's
# "Tracker \"idealTree\" already exists" bug (npm/cli#7596).
WORKDIR /opt/playwright-browsers
COPY package.json package-lock.json ./
COPY .gitlab-ci/scripts/install-playwright-browsers.sh /usr/local/bin/
# One install per browser, each with retries (see the script): `--with-deps` runs
# apt-get update internally, which fails on a mid-sync Ubuntu mirror.
RUN npm ci --ignore-scripts && \
    install-playwright-browsers.sh && \
    rm -rf node_modules package.json package-lock.json

