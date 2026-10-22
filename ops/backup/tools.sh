# Runs a MongoDB database tool locally, or inside the dev container when
# MONGO_TOOLS=docker (or when the tool isn't installed). Data goes through
# stdin/stdout, so archives stay on the host either way.
MONGO_CONTAINER="${MONGO_CONTAINER:-eswear-mongo-1}"

mongo_tool() {
  local tool="$1"; shift
  if [[ "${MONGO_TOOLS:-}" == "docker" ]] || ! command -v "$tool" >/dev/null 2>&1; then
    # Inside the container the database is on its own localhost.
    local args=()
    for a in "$@"; do args+=("${a//localhost:27017/127.0.0.1:27017}"); done
    docker exec -i "$MONGO_CONTAINER" "$tool" "${args[@]}"
  else
    "$tool" "$@"
  fi
}
