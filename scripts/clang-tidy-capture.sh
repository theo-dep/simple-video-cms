#!/bin/sh
# CMAKE_CXX_CLANG_TIDY wrapper: appends clang-tidy diagnostics to $CLANG_TIDY_LOG (set by the CI job),
# exit code preserved so WarningsAsErrors still fails the build.
LOG="${CLANG_TIDY_LOG:-clang-tidy-raw.log}"
clang-tidy-22 "$@" 2>>"$LOG"
exit $?
