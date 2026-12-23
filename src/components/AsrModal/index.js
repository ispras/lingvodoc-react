import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button, Dropdown, Icon, Loader, Message, Modal, Segment, Tab, Table } from "semantic-ui-react";
import { useLazyQuery } from "@apollo/client";
import PropTypes from "prop-types";

import { queryUserStorage } from "backend";
import LabelStudioButton from "components/LabelStudioButton";
import TranslationContext from "Layout/TranslationContext";
import {
  downloadUserStorageFile,
  formatStorageDate,
  formatStorageSize,
  getFileExtension,
  getGraphQLErrorMessage,
  getStorageBaseName
} from "utils/userStorage";

import "./styles.scss";

/*
 * Endpoints used:
 *   GET  /health           -> { status: "ok" }
 *   POST /transcribe       -> multipart { file } -> { text, duration_seconds, processing_sec }
 */

const ASR_BASE_URL = window.ASR_SERVICE_URL || "/asr";

// The port is passed as the first path parameter after /asr and is used by
// nginx to proxy requests to 10.100.194.95:<port>.
const ASR_LANGUAGES = [
  { key: "hy", port: 8000, label: "Armenian", labelStudioPort: 8093, storageFolder: "armenian" },
  { key: "ka", port: 8001, label: "Georgian", labelStudioPort: 8094, storageFolder: "georgian" },
  { key: "sah", port: 8002, label: "Yakut", labelStudioPort: 8095, storageFolder: "sakha" }
];

// Audio datasets are read from a shared storage (not the current user's own one).
const STORAGE_OWNER_LOGIN = "a.aleksanyan";
const STORAGE_DATASETS_ROOT = "asr-datasets";

const HEALTH_POLL_MS = 4000;

const ACCEPTED_EXTENSIONS = ["wav", "mp3", "ogg", "flac", "webm"];
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map(e => `.${e}`).join(",");

const SOURCE_LOCAL = "local";
const SOURCE_STORAGE = "storage";

const AsrModal = ({ onClose }) => {
  const getTranslation = useContext(TranslationContext);

  const [language, setLanguage] = useState(ASR_LANGUAGES[0].key);
  const [serviceUp, setServiceUp] = useState(null); // null = checking, bool after first response
  const [source, setSource] = useState(SOURCE_LOCAL);
  const [file, setFile] = useState(null);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [storageSelectedName, setStorageSelectedName] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [result, setResult] = useState(null); // { text, duration_seconds, ... }
  const [sentNotice, setSentNotice] = useState(null);

  const [loadStorage, { data: storageData, loading: storageLoading, error: storageError }] = useLazyQuery(
    queryUserStorage,
    { fetchPolicy: "network-only" }
  );

  const fileInputRef = useRef(null);
  const recorderRef = useRef(null); // MediaRecorder
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const downloadAbortRef = useRef(null);
  const downloadRequestRef = useRef(0);

  const selectedLanguage = ASR_LANGUAGES.find(l => l.key === language) || ASR_LANGUAGES[0];
  const asrBaseUrl = `${ASR_BASE_URL}/${selectedLanguage.port}`;
  const storageFolderPrefix = `${STORAGE_DATASETS_ROOT}/${selectedLanguage.storageFolder}/`;

  const storageAudioEntries = useMemo(() => {
    const entries = (storageData?.user_storage || []).filter(
      entry =>
        !entry.is_dir &&
        entry.name.startsWith(storageFolderPrefix) &&
        getStorageBaseName(entry.name) !== ".empty"
    );

    return entries
      .filter(entry => ACCEPTED_EXTENSIONS.includes(getFileExtension(entry.name)))
      .sort((first, second) => first.name.localeCompare(second.name));
  }, [storageData, storageFolderPrefix]);

  useEffect(() => {
    let cancelled = false;
    const checkHealth = async () => {
      try {
        const resp = await fetch(`${asrBaseUrl}/health`, { method: "GET" });
        if (!cancelled) {
          setServiceUp(resp.ok);
        }
      } catch (e) {
        if (!cancelled) {
          setServiceUp(false);
        }
      }
    };
    checkHealth();
    const t = setInterval(checkHealth, HEALTH_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [asrBaseUrl]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state === "recording") {
        try { recorderRef.current.stop(); } catch (e) { /* noop */ }
      }
      downloadRequestRef.current += 1;
      if (downloadAbortRef.current) {
        try { downloadAbortRef.current.abort(); } catch (e) { /* noop */ }
        downloadAbortRef.current = null;
      }
    };
  }, []);

  const resetResult = () => {
    setResult(null);
    setErrorMessage(null);
    setSentNotice(null);
  };

  const onLanguageChange = (e, { value }) => {
    if (value === language) return;
    setLanguage(value);
    setServiceUp(null);
    resetResult();
  };

  const onSourceOptionSelected = (e, { value }) => {
    if (submitting || recording || downloading) return;

    if (value === SOURCE_LOCAL) {
      if (source !== SOURCE_LOCAL) {
        setSource(SOURCE_LOCAL);
        setFile(null);
        setStorageSelectedName(null);
        resetResult();
      }

      if (fileInputRef.current) {
        fileInputRef.current.click();
      }
      return;
    }

    if (value === SOURCE_STORAGE && source !== SOURCE_STORAGE) {
      setSource(SOURCE_STORAGE);
      setFile(null);
      setStorageSelectedName(null);
      resetResult();
      loadStorage({ variables: { login: STORAGE_OWNER_LOGIN } });
    }
  };

  const selectStorageFile = async entry => {
    if (submitting || recording) return;

    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
    }

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    downloadAbortRef.current = controller;
    const requestId = ++downloadRequestRef.current;

    setStorageSelectedName(entry.name);
    setFile(null);
    resetResult();
    setDownloading(true);

    try {
      const downloadedFile = await downloadUserStorageFile(entry.name, {
        signal: controller?.signal,
        fallbackErrorMessage: getTranslation("Download failed"),
        ownerLogin: STORAGE_OWNER_LOGIN
      });

      if (requestId !== downloadRequestRef.current) return;

      if (!ACCEPTED_EXTENSIONS.includes(getFileExtension(downloadedFile.name))) {
        setErrorMessage(
          getTranslation("Please select an audio file in wav, mp3, ogg, flac or webm format") + "."
        );
        return;
      }

      setFile(downloadedFile);
    } catch (e) {
      if (e?.name === "AbortError" || requestId !== downloadRequestRef.current) return;
      setErrorMessage(e?.message || getTranslation("Download failed"));
    } finally {
      if (requestId === downloadRequestRef.current) {
        setDownloading(false);
        downloadAbortRef.current = null;
      }
    }
  };

  const onFilePicked = e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const ext = getFileExtension(f.name);
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setErrorMessage(getTranslation("Please select an audio file in wav, mp3, ogg, flac or webm format") + ".");
      setFile(null);
      return;
    }
    resetResult();
    setFile(f);
    e.target.value = ""; // allow re-picking the same file
  };

  const startRecording = async () => {
    setErrorMessage(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorMessage(getTranslation("Audio recording is not supported in this browser") + ".");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      rec.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType });
        const ext = rec.mimeType.includes("webm") ? "webm" : "ogg";
        const recorded = new File([blob], `recording.${ext}`, { type: rec.mimeType });
        resetResult();
        setFile(recorded);
        setRecording(false);
        setElapsedSec(0);
        clearInterval(timerRef.current);
      };
      recorderRef.current = rec;
      resetResult();
      setSource(SOURCE_LOCAL);
      setStorageSelectedName(null);
      setFile(null);
      rec.start();
      setRecording(true);
      setElapsedSec(0);
      timerRef.current = setInterval(() => setElapsedSec(s => s + 1), 1000);
    } catch (err) {
      setErrorMessage(getTranslation("Microphone access denied or unavailable") + ".");
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    }
  };

  const submit = async () => {
    if (!file || downloading) return;
    setSubmitting(true);
    setErrorMessage(null);
    setResult(null);
    setSentNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file, file.name || "audio.wav");
      const resp = await fetch(`${asrBaseUrl}/transcribe`, { method: "POST", body: fd });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.text) {
        setErrorMessage(data.error || `${getTranslation("Transcription failed")} (HTTP ${resp.status})`);
        return;
      }
      setResult(data);
    } catch (e) {
      setErrorMessage(getTranslation("Could not reach the ASR service") + ".");
    } finally {
      setSubmitting(false);
    }
  };

  const sendToLingvodoc = () => {
    /* The ASR service returns plain/formatted text; wiring into a Lingvodoc entity
     * requires a perspective target, so for now expose the plain text for copy and
     * show a notice. Kept as a stub for the future GraphQL upload. */
    if (result && result.text && navigator.clipboard) {
      navigator.clipboard.writeText(result.text).then(
        () => setSentNotice(getTranslation("Transcription copied to clipboard") + "."),
        () => setSentNotice(getTranslation("Copy failed — please select and copy the text manually") + ".")
      );
    }
  };

  const formatElapsed = s => {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  };

  const resultPanes = [
    {
      menuItem: getTranslation("Formatted transcription"),
      render: () => (
        <Tab.Pane>
          <pre className="asr-result-pre">{result ? result.text : ""}</pre>
        </Tab.Pane>
      )
    },
    {
      menuItem: getTranslation("Text only"),
      render: () => (
        <Tab.Pane>
          <pre className="asr-result-pre">{result ? result.plain_text : ""}</pre>
        </Tab.Pane>
      )
    }
  ];

  const languageOptions = ASR_LANGUAGES.map(({ key, label }) => ({
    key,
    value: key,
    text: getTranslation(label)
  }));

  const sourceOptions = [
    { key: SOURCE_LOCAL, value: SOURCE_LOCAL, text: getTranslation("From computer") },
    {
      key: SOURCE_STORAGE,
      value: SOURCE_STORAGE,
      text: getTranslation("Storage")
    }
  ];

  let fileStatusText;
  if (downloading) {
    fileStatusText = storageSelectedName
      ? `${getStorageBaseName(storageSelectedName)} — ${getTranslation("Loading")}...`
      : `${getTranslation("Loading")}...`;
  } else if (file) {
    fileStatusText = file.name;
  } else if (source === SOURCE_STORAGE) {
    fileStatusText = getTranslation("Select an audio file from storage");
  } else {
    fileStatusText = getTranslation("wav, mp3, ogg, flac or webm");
  }

  const storagePanelLoading = storageLoading || (!storageData && !storageError);

  return (
    <Modal open dimmer closeIcon onClose={onClose} className="lingvo-modal2 asr-modal">
      <Modal.Header>
        {`${getTranslation("Speech recognition")} (${getTranslation(selectedLanguage.label)})`}
      </Modal.Header>
      <Modal.Content>
        <div className="asr-field-row">
          <span className="asr-field-label">{getTranslation("Language")}:</span>
          <Dropdown
            className="asr-language-select"
            selection
            compact
            options={languageOptions}
            value={language}
            disabled={submitting || recording || downloading}
            onChange={onLanguageChange}
          />
        </div>

        {serviceUp === null && (
          <Segment basic>
            <Loader active inline="centered" />
          </Segment>
        )}

        {serviceUp === false && (
          <Message warning>
            <Message.Header>{getTranslation("ASR service is unavailable")}</Message.Header>
            <p>
              {getTranslation("The speech recognition service is not responding at")}{" "}
              <code>{asrBaseUrl}</code>.{" "}
              {getTranslation(
                "Make sure the speech recognition service for the selected language is running, then reload this dialog"
              ) + "."}
            </p>
          </Message>
        )}

        {serviceUp && (
          <div>
            <div className="asr-field-row">
              <input
                ref={fileInputRef}
                id="asr-file-input"
                type="file"
                accept={ACCEPT_ATTR}
                style={{ display: "none" }}
                onChange={onFilePicked}
              />
              <Dropdown
                className="asr-source-dropdown"
                disabled={submitting || recording || downloading}
                icon={{ name: "dropdown", style: { color: "inherit" } }}
                trigger={
                  <Button
                    className="lingvo-button-violet"
                    disabled={submitting || recording || downloading}
                  >
                    {getTranslation("Select audio")}
                  </Button>
                }
                options={sourceOptions}
                onChange={onSourceOptionSelected}
              />
              <span className="asr-file-name">{fileStatusText}</span>
            </div>

            {source === SOURCE_STORAGE && (
              <div className="asr-storage-panel">
                {storagePanelLoading && <Loader active inline="centered" content={getTranslation("Loading")} />}
                {!storagePanelLoading && storageError && (
                  <Message negative compact>
                    {getGraphQLErrorMessage(storageError) ||
                      `${getTranslation("General error, please contact administrators")}.`}
                  </Message>
                )}
                {!storagePanelLoading && !storageError && storageAudioEntries.length === 0 && (
                  <Message info compact>
                    {getTranslation("No files")}
                  </Message>
                )}
                {!storagePanelLoading && !storageError && storageAudioEntries.length > 0 && (
                  <Table celled compact selectable size="small" className="asr-storage-table">
                    <Table.Header>
                      <Table.Row>
                        <Table.HeaderCell>{getTranslation("Name")}</Table.HeaderCell>
                        <Table.HeaderCell collapsing>{getTranslation("Size")}</Table.HeaderCell>
                        <Table.HeaderCell collapsing>{getTranslation("Last modified at")}</Table.HeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {storageAudioEntries.map(entry => (
                        <Table.Row
                          key={entry.name}
                          active={entry.name === storageSelectedName}
                          onClick={() => selectStorageFile(entry)}
                          style={{ cursor: submitting || recording ? "default" : "pointer" }}
                        >
                          <Table.Cell title={entry.name}>
                            <div>{getStorageBaseName(entry.name)}</div>
                            <div className="asr-storage-path">{entry.name}</div>
                          </Table.Cell>
                          <Table.Cell collapsing>{formatStorageSize(entry.size)}</Table.Cell>
                          <Table.Cell collapsing>{formatStorageDate(entry.last_modified)}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table>
                )}
              </div>
            )}

            <div className="asr-field-row">
              <span className="asr-or">{getTranslation("or")}</span>
              {!recording ? (
                <Button
                  className="lingvo-button-basic-black"
                  icon
                  labelPosition="left"
                  disabled={submitting || downloading}
                  onClick={startRecording}
                >
                  <Icon name="microphone" />
                  {getTranslation("Record audio")}
                </Button>
              ) : (
                <Button
                  className="lingvo-button-redder"
                  icon
                  labelPosition="left"
                  onClick={stopRecording}
                >
                  <Icon name="stop" />
                  {`${getTranslation("Stop")} (${formatElapsed(elapsedSec)})`}
                </Button>
              )}
            </div>

            <div className="asr-field-row">
              <Button
                className="lingvo-button-greenest"
                disabled={!file || submitting || recording || downloading}
                loading={submitting}
                onClick={submit}
              >
                {getTranslation("Recognize")}
              </Button>
            </div>

            {errorMessage && (
              <Message negative compact>
                {errorMessage}
              </Message>
            )}

            {result && (
              <div>
                <div className="asr-result-meta">
                  {result.duration_seconds !== undefined && (
                    <span>
                      {getTranslation("Duration")}: {result.duration_seconds.toFixed
                        ? result.duration_seconds.toFixed(2)
                        : result.duration_seconds}{" "}
                      s
                    </span>
                  )}
                </div>
                <Tab panes={resultPanes} />
                <div className="asr-actions-row">
                  <Button
                    className="lingvo-button-violet"
                    disabled={!result.text}
                    onClick={sendToLingvodoc}
                  >
                    {getTranslation("Copy transcription")}
                  </Button>
                  {sentNotice && <span className="asr-sent-notice">{sentNotice}</span>}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal.Content>
      <Modal.Actions>
        <div className="asr-modal-actions">
          <LabelStudioButton port={selectedLanguage.labelStudioPort} />
          <Button className="lingvo-button-basic-black" onClick={onClose}>
            {getTranslation("Close")}
          </Button>
        </div>
      </Modal.Actions>
    </Modal>
  );
};

AsrModal.propTypes = {
  onClose: PropTypes.func.isRequired
};

export default AsrModal;
