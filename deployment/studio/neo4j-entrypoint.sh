#!/bin/bash
set -euo pipefail
# This wrapper runs before the inspected upstream 2025.04 entrypoint drops privileges.
password="$(cat /studio/private/database-password)"
export NEO4J_AUTH="neo4j/${password}"
unset password
exec /startup/docker-entrypoint.sh "$@"
