/* Opening files, including the encrypted ones. Nothing is uploaded: the File is
   read straight into an ArrayBuffer and stays in this tab. */
import React from "react";
import { Button, Dialog, Input } from "../ds/baseplate.jsx";
import { useSession, isPasswordError } from "../state/session.jsx";
import { useToast } from "../components/ToastHost.jsx";
import { Progress } from "../components/Progress.jsx";
import { plural } from "../lib/util.js";

export function useOpener() {
  const session = useSession();
  const toast = useToast();
  const [pending, setPending] = React.useState(null);
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(null);

  const openOne = React.useCallback(
    async function (file, pw, replaced) {
      const looksPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
      if (!looksPdf) {
        toast("Skipped " + file.name, "Only PDF files can be opened.", "warning");
        return false;
      }
      setBusy({ name: file.name, value: 0 });
      try {
        const result = await session.addFile(file, pw, function (v) {
          setBusy({ name: file.name, value: v });
        });
        toast(file.name, plural(result.pages.length, "page", "pages") + (replaced ? " opened." : " added."), "success");
        return true;
      } catch (err) {
        if (isPasswordError(err)) {
          setPending({ file: file, wrong: Boolean(pw) });
          return false;
        }
        toast("Could not open " + file.name, err && err.message ? err.message : "The file could not be read.", "danger");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [session, toast]
  );

  /**
   * @param files       FileList or array
   * @param options     { replace: true } closes the current document first.
   *                    Several files chosen at once always land in one working
   *                    document, in the order they were picked.
   */
  const openFiles = React.useCallback(
    async function (files, options) {
      const list = Array.from(files || []);
      if (!list.length) return;
      const replacing = Boolean(options && options.replace);
      if (replacing) session.close();
      for (const file of list) {
        /* eslint-disable no-await-in-loop */
        await openOne(file, null, replacing);
      }
    },
    [openOne, session]
  );

  async function submitPassword() {
    const file = pending.file;
    setPending(null);
    const ok = await openOne(file, password);
    if (ok) setPassword("");
  }

  const dialog = (
    <Dialog
      open={Boolean(pending)}
      onClose={function () {
        setPending(null);
        setPassword("");
      }}
      title="This file is protected"
      width={380}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={function () {
              setPending(null);
              setPassword("");
            }}
          >
            Cancel
          </Button>
          <Button variant="primary" onClick={submitPassword} disabled={!password}>
            Open
          </Button>
        </>
      }
    >
      <div className="stack">
        <span>{pending ? pending.file.name : ""} needs a password to open.</span>
        <Input
          label="Password"
          type="password"
          autoFocus
          value={password}
          error={pending && pending.wrong ? "That password was not accepted." : undefined}
          onChange={function (e) {
            setPassword(e.target.value);
          }}
          onKeyDown={function (e) {
            if (e.key === "Enter" && password) submitPassword();
          }}
        />
      </div>
    </Dialog>
  );

  const progress = busy ? (
    <div style={{ minWidth: 180 }}>
      <Progress value={busy.value} label={"Reading " + busy.name} />
    </div>
  ) : null;

  return { openFiles: openFiles, dialog: dialog, progress: progress, busy: busy };
}
