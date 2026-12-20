# Murmur

Silent English dictation for Apple silicon Macs. Murmur uses the camera to read your lips, then types a short phrase into the focused text field when you pause. It runs in the menu bar and never requests microphone access.

**Experimental · macOS 14+ · English only.** The optional [English model](https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx/tree/9359b251b8d9b8e2d63bada99013bb92eee3b087) is restricted to **research and non-commercial use**. Do not use it for commercial work. Visual speech is ambiguous and errors are common. Review the output before sending anything.

<p>
  <img src="web/setup.png" width="265" alt="Murmur setup with English model download">
  <img src="web/ready.png" width="265" alt="Direct typing and practice controls">
  <img src="web/result.png" width="265" alt="Example phrase with edit and copy actions">
</p>

## Install on a Mac

You need an Apple silicon Mac with macOS Sonoma 14 or later, a camera, [Node.js 24 with npm](https://nodejs.org/en/download), and the Apple command line tools. Run `xcode-select --install` in Terminal if Git or `codesign` is missing. Keep an internet connection for setup. No developer account is needed for a local build.

1. Open Terminal. Clone this repository, install the locked dependencies, prepare the tracker, and run the tests.

   ```sh
   git clone https://github.com/dmatt/murmur-mac.git
   cd murmur-mac
   npm ci --ignore-scripts
   npm run prepare
   npm test
   ```

   If you used GitHub’s **Code → Download ZIP**, unzip the archive, open Terminal in the extracted directory and start at `npm ci --ignore-scripts`.

2. Build the app and reveal the archive in Finder.

   ```sh
   npm run package
   open -R dist/Murmur-Mac.zip
   ```

3. Double-click **Murmur-Mac.zip**, drag **Murmur.app** into **Applications**, and open it. The lips icon appears in the menu bar. The build is ad hoc signed and Apple has not notarized it. If macOS blocks it, review [Apple’s guidance](https://support.apple.com/guide/mac-help/mh40616/mac) and verify the source before proceeding.
4. Choose **Download English model** only if the [model terms](https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx) allow your use. The app downloads 203 MB from Hugging Face, verifies the files against pinned SHA-256 hashes, and can then run offline. The repository contains no English weights or vocabulary.
5. Choose **Practice** and click **Start practice**. Grant Camera access. Check framing with the eye button. When you see **Ready to practice**, mouth a short sentence and pause. The result stays in the panel.
6. To type into other apps, pause Practice and choose **Direct typing**. Click **Allow Accessibility** if prompted. In **System Settings → Privacy & Security → Accessibility**, enable Murmur only if you trust the build. Restart the app if requested. Practice does not need this permission.
7. Click in a blank TextEdit document. Press **Control + Option + M** to start. Face the camera, mouth a short phrase and pause. Press the shortcut again to stop. Wait for each phrase to appear before changing fields.

## Try it in a browser

After step 1, run `npm run web` and open [http://127.0.0.1:3000](http://127.0.0.1:3000) in a recent desktop browser. Choose **Try in browser**, download the model, then choose **Start camera**. This mode uses WebAssembly SIMD and works within the tab. Use Copy to take the result elsewhere. Switching tabs pauses the camera. Closing the dialog clears the result and releases the model. The browser may cache downloaded files.

Stop the server with Control + C in Terminal. To change the port, run `PORT=3010 npm run web`. The local Mac download link serves your own build after step 2. Before then, it leads to the build instructions.

## While working

- Press **Control + Option + M** to start or pause from any app. Pausing releases the camera and discards unfinished phrases. If the shortcut is already taken, use the menu bar instead.
- Click the lips in the menu bar to show or hide the panel. **Closing the panel leaves dictation running.** A dot beside the icon indicates an active session. An exclamation point means a phrase was held for review. Right-click for Pause or Quit.
- A phrase is normally finished after about 0.7 seconds of stillness. The app splits continuous motion at about 12 seconds. Short, naturally articulated phrases work best. Under Settings, choose a longer pause for slower speech or **Deliberate** if small movements trigger recognition.
- A pencil beside the last phrase lets you save a recurring correction. Edit the left side to just the words being misread. For example, map “air drop” to “AirDrop”. Corrections apply to future phrases. Manage or remove them under **Settings → Saved corrections**. Opening the editor pauses the camera.
- Enable **Open at login** in Settings to keep the menu bar app handy. The camera starts off. Locking the screen or sleeping the Mac pauses capture and clears the last phrase.

## What to expect

A lip reader cannot distinguish all speech sounds. Similar mouth shapes, quiet mouthing, facial hair, camera angle, poor light, low frame rates, eating and other movement can cause misses or incorrect text. Murmur has no way to verify who is in front of the camera or whether they intend to dictate. Pause when you step away, eat or join a conversation. The built-in uncertainty check is a heuristic and can allow confident mistakes. Practice mode keeps all results in the panel.

Direct typing requires an editable macOS Accessibility field. Murmur checks the app, window, field and, when available, caret or selection at the beginning of a phrase and again before insertion. A selection can be replaced just as when typing. The app skips recognized secure inputs and avoids typing when a command modifier is held. Some web editors, remote desktops, protected inputs, terminals and custom controls do not expose standard editing information. If an app does not accept a phrase, use the copy button and paste it yourself. The fallback that posts Unicode events cannot confirm delivery. Murmur never presses Return or clicks Send.

## Data and removal

Video frames, cropped mouth images and decoded phrases are processed in memory. No recording or transcript history is written by the app. The panel keeps the most recent phrase until cleared, replaced, locked or quit. The clipboard is used only when you click Copy. Anything typed into another app is subject to that app's storage and privacy settings.

The English weights, settings and any corrections you explicitly save live under `~/Library/Application Support/Murmur/`. Corrections are stored as plain text. Avoid saving secrets. The download host receives ordinary network metadata when you install the model. Recognition does not send camera frames or text to a server.

To remove Murmur, turn off Open at login, quit from the menu bar, remove its Camera and Accessibility permissions, and move the app and its Application Support directory to the Trash.

## Development and verification

- `npm run prepare` installs the tracking assets under `src/vendor` and copies the browser runtime to `web/ort`. The build pins the tracker downloads by digest and dependency tarballs through the lockfile.
- `npm run package` stages the Mac app in `dist/build`, verifies downloads, signs it locally, checks the arm64 binaries and bundle, and writes `dist/Murmur-Mac.zip`. The same command supports Linux x64 cross-builds with curl, tar, zip and unzip. Linux uses a pinned rcodesign binary.
- For local development on a Mac, run `node node_modules/electron/install.js` once after preparation, then `npm start`. Electron has separate permissions from the packaged app.
- `npm test` covers alignment, timing, motion gating, decoding, corrections, download integrity, cancellation and simulated Accessibility calls. The Linux build has also been exercised with a prerecorded silent clip through a simulated webcam. This does not establish accuracy for any individual.
- Physical Mac testing is still needed for Gatekeeper, camera prompts, the global shortcut, login behavior and edits across apps. Test in a disposable document before using direct typing.

## Terms and credits

See [third-party notices](NOTICES.md) for the visual speech model, Auto-AVSR reference data, tracking assets, runtimes and typefaces. Each dependency retains its own terms. No separate open-source license has been granted for the original Murmur code.
