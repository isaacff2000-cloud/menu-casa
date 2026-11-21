#!/usr/bin/env bash
# Falla si el repositorio lleva algo que no debe ser público: claves, correos o identificadores de la hoja.
set -euo pipefail
cd "$(dirname "$0")/.."
patrones=('PRIVATE KEY' 'private_key' 'client_secret' '@gmail\.com' 'docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]{20}' '\b1[A-Za-z0-9_-]{43}\b' 'ghp_[A-Za-z0-9]{20}' 'keystore')
fallo=0
for p in "${patrones[@]}"; do
  if git ls-files -z | grep -zv '^deploy/comprobar_limpio.sh$' | xargs -0 grep -nIE "$p" 2>/dev/null; then
    echo "→ Encontrado algo que parece privado: $p"; fallo=1
  fi
done
git ls-files | grep -E '\.(db|keystore|jks|p12|pem)$' && { echo '→ Hay archivos de datos o claves en el repositorio'; fallo=1; }
[[ $fallo == 0 ]] && echo 'Repositorio limpio: sin datos ni claves.'
exit $fallo
