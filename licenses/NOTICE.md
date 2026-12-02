# Attribution

The game code and illustrated monsters and scenery are distributed under the root MIT license. Art, microphone capture and the robot microphone bridge are adapted from [Echo Wilds](https://github.com/MetooLaziest/echo-wilds/tree/c0bff75dfe994274092af358d51da27ef569fdac), copyright 2026 Echo Wilds contributors. The three additional wild forms recolor its original creatures.

The Android build bundles [Vosk](https://github.com/alphacep/vosk-api), copyright Alpha Cephei Inc., and the US English 0.15, Mandarin Chinese 0.22 and Japanese 0.22 small models from the [official Vosk model list](https://alphacephei.com/vosk/models). These components use Apache License 2.0. [JNA](https://github.com/java-native-access/jna) is redistributed under its Apache License 2.0 option. The license text is included in this directory. The build downloads the original packages and verifies their SHA-256 checksums.

The bundled curriculum demonstrations are synthesized from text written for this project. Japanese samples use [eSpeak NG](https://github.com/espeak-ng/espeak-ng). No speech synthesizer is required at play time.

English samples are synthesized with Piper and the US English LJSpeech medium voice, trained on the public-domain LJ Speech Dataset. [Voice model card](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ljspeech/medium/MODEL_CARD) · [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/).
