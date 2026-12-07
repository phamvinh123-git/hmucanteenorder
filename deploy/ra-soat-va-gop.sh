#!/bin/sh
# Audit, merge the certain double accounts, audit again. Run from the project folder on the server:
#   sh deploy/ra-soat-va-gop.sh
# It merges only when the preview finds exactly the 4 expected pairs; anything else stops it before any change.
set -u
cd "$(dirname "$0")/.."

echo "##### 1. RA SOAT TRUOC KHI GOP"
node prisma/health-check.mjs

echo
echo "##### 2. XEM TRUOC VIEC GOP TAI KHOAN"
PREVIEW=$(node prisma/merge-accounts.mjs)
echo "$PREVIEW"
PAIRS=$(echo "$PREVIEW" | grep -c '^  - ')

if [ "$PAIRS" = "4" ]; then
  echo
  echo "##### 3. GOP 4 CAP TAI KHOAN"
  node prisma/merge-accounts.mjs --apply
else
  echo
  echo "##### DUNG: thay $PAIRS cap thay vi 4, KHONG gop gi. Gui ket qua nay cho nguoi ho tro."
fi

echo
echo "##### 4. RA SOAT SAU KHI GOP"
node prisma/health-check.mjs
