FROM ubuntu:26.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get -qq update && \
    apt-get -qq dist-upgrade && \
    apt-get install -y -qq --no-install-recommends \
        npm \
    && apt-get -qq clean

WORKDIR /app

COPY package.json package-lock.json ./

# --ignore-scripts keeps dependency install scripts out of the image build
# the @theo-dep/tunnelpp binary download is run manually
RUN npm ci --ignore-scripts \
    && node node_modules/@theo-dep/tunnelpp/scripts/install.js \
    && mv node_modules/@theo-dep/tunnelpp/vendor/tunnelpp-client /usr/local/bin/tunnelpp-client \
    && rm -rf node_modules

ENTRYPOINT ["/usr/local/bin/tunnelpp-client"]
