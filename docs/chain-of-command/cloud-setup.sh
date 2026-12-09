#!/bin/bash
# Chain of Command: cloud environment setup script.
# Paste this into the Setup script box of your cloud environment at claude.ai/code.
# It runs before Claude Code starts, and its result is cached for later sessions,
# so it must finish in under about five minutes.

# graphify: the knowledge graph for code and for the vault. The PyPI name has a double y.
uv tool install graphifyy &

# RTK, Apache-2.0 edition (rtk-oss), then its Claude Code hook.
(
  curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh | RTK_EDITION=oss sh \
    && "$HOME/.local/bin/rtk" init -g
) &

wait
