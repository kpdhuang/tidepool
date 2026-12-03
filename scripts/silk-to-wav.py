#!/usr/bin/env python3
import sys

import pilk

pilk.silk_to_wav(sys.argv[1], sys.argv[2], rate=24000)
