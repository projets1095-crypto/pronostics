#!/usr/bin/env bash
# Enregistre l'avancement sur la branche « test-cotes » (jamais sur le site)
set -e
cd "$1"; git add -A; git diff --cached --quiet && exit 0
git commit -qm "Cotes passées : avancement"; git push -q origin HEAD:test-cotes
