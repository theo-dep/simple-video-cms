#!/usr/bin/env bash
# Seed the review app container of `deploy review` (.gitlab-ci/review.yml) with the demo dataset.
# The job image has no node and bind mounts don't cross the docker-in-docker boundary, so scripts/
# (plus tests/scripts/ for the fixtures fetcher) is streamed into a one-off $CONTAINER_CI_IMAGE
# container on the review network, which runs scripts/seed-demo-app.sh against http://$CONTAINER_NAME:8080.
#
# env: NETWORK_NAME, CONTAINER_NAME, CONTAINER_CI_IMAGE (set by the job), CI_PROJECT_DIR,
#      CI_JOB_TOKEN + CI_API_V4_URL + CI_PROJECT_ID (fixtures registry, CI),
#      SUPER_ADMIN_PASSWORD (super admin credential; DEMO_MODE=1 allows the "admin" fallback if unset;
#      the demo users are seeded without a password)
set -euo pipefail

: "${NETWORK_NAME:?NETWORK_NAME is not set}"
: "${CONTAINER_NAME:?CONTAINER_NAME is not set}"
: "${CONTAINER_CI_IMAGE:?CONTAINER_CI_IMAGE is not set}"
: "${CI_PROJECT_DIR:?CI_PROJECT_DIR is not set}"

tar -C "$CI_PROJECT_DIR" -cz scripts tests/scripts \
  | docker run --rm -i --network "$NETWORK_NAME" \
      --env CI_JOB_TOKEN --env CI_API_V4_URL --env CI_PROJECT_ID \
      --env SUPER_ADMIN_PASSWORD \
      --env DEMO_MODE=1 \
      --env SEED_BASE_URL="http://$CONTAINER_NAME:8080" \
      "$CONTAINER_CI_IMAGE" bash -c 'mkdir -p /work && tar -xz -C /work && cd /work && bash scripts/seed-demo-app.sh'
