import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button, Dropdown, Icon, Loader, Message, Tab, Table } from "semantic-ui-react";
import { useLazyQuery } from "@apollo/client";
import PropTypes from "prop-types";

import { queryUserStorage } from "backend";
import SpeechModal, {
  getSpeechLanguage,
  getSpeechLanguageOptions,
  SelectButton,
  SPEECH_LANGUAGE_HINT,
  SPEECH_LANGUAGES,
  useServiceHealth
} from "components/SpeechModal";
import TranslationContext from "Layout/TranslationContext";
import {
  copyTextToClipboard,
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

// Audio datasets are read from a shared storage (not the current user's own one).
const STORAGE_OWNER_LOGIN = "a.aleksanyan";
const STORAGE_DATASETS_ROOT = "asr-datasets";

const ACCEPTED_EXTENSIONS = ["wav", "mp3", "ogg", "flac", "webm"];
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map(e => `.${e}`).join(",");

const SOURCE_LOCAL = "local";
const SOURCE_STORAGE = "storage";
const SOURCE_RECORD = "record";

const formatElapsed = seconds => {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${rest < 10 ? "0" : ""}${rest}`;
};

const AsrModal = ({ onClose }) => {
  const getTranslation = useContext(TranslationContext);

  const [language, setLanguage] = useState(SPEECH_LANGUAGES[0].key);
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

  const busy = submitting || recording || downloading;

  const selectedLanguage = getSpeechLanguage(language);
  const asrBaseUrl = `${ASR_BASE_URL}/${selectedLanguage.asrPort}`;
  const [serviceUp, setServiceUp] = useServiceHealth(asrBaseUrl);
  const storageFolderPrefix = `${STORAGE_DATASETS_ROOT}/${selectedLanguage.storageFolder}/`;

  const storageAudioEntries = useMemo(() => {
    return (storageData?.user_storage || [])
      .filter(
        entry =>
          !entry.is_dir &&
          entry.name.startsWith(storageFolderPrefix) &&
          getStorageBaseName(entry.name) !== ".empty" &&
          ACCEPTED_EXTENSIONS.includes(getFileExtension(entry.name))
      )
      .sort((first, second) => first.name.localeCompare(second.name));
  }, [storageData, storageFolderPrefix]);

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

  const resetSourceSelection = nextSource => {
    setSource(nextSource);
    setFile(null);
    setStorageSelectedName(null);
    resetResult();
  };

  const onLanguageChange = (e, { value }) => {
    if (value === language) return;
    setLanguage(value);
    setServiceUp(null);
    resetResult();
  };

  const handleSourceOption = value => {
    if (busy) return;

    if (value === SOURCE_RECORD) {
      startRecording();
      return;
    }

    if (value === SOURCE_LOCAL) {
      if (source !== SOURCE_LOCAL) {
        resetSourceSelection(SOURCE_LOCAL);
      }

      if (fileInputRef.current) {
        fileInputRef.current.click();
      }
      return;
    }

    if (value === SOURCE_STORAGE && source !== SOURCE_STORAGE) {
      resetSourceSelection(SOURCE_STORAGE);
      loadStorage({ variables: { login: STORAGE_OWNER_LOGIN } });
    }
  };

  // Semantic UI Dropdown calls onChange only when the selected value changes,
  // so clicking the same option twice in a row (e.g. "From computer") would be
  // ignored. Option-level onClick handles every mouse click; onChange is kept
  // for keyboard selection.
  const onSourceOptionSelected = (event, { value }) => {
    if (event.type === "click") return;
    handleSourceOption(value);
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
      resetSourceSelection(SOURCE_LOCAL);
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
    resetResult();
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

  const copyTranscription = async () => {
    if (!result?.text) return;

    const copied = await copyTextToClipboard(result.text);
    setSentNotice(
      getTranslation(
        copied
          ? "Transcription copied to clipboard"
          : "Copy failed — please select and copy the text manually"
      ) + "."
    );
  };

  const resultPanes = [
    {
      menuItem: getTranslation("Formatted transcription"),
      render: () => (
        <Tab.Pane>
          <pre className="asr-result-pre">{result?.text || ""}</pre>
        </Tab.Pane>
      )
    },
    {
      menuItem: getTranslation("Text only"),
      render: () => (
        <Tab.Pane>
          <pre className="asr-result-pre">{result?.plain_text || ""}</pre>
        </Tab.Pane>
      )
    }
  ];

  const sourceOptions = [
    {
      key: SOURCE_LOCAL,
      value: SOURCE_LOCAL,
      text: getTranslation("From computer"),
      onClick: () => handleSourceOption(SOURCE_LOCAL)
    },
    {
      key: SOURCE_STORAGE,
      value: SOURCE_STORAGE,
      text: getTranslation("Storage"),
      onClick: () => handleSourceOption(SOURCE_STORAGE)
    },
    {
      key: SOURCE_RECORD,
      value: SOURCE_RECORD,
      text: getTranslation("Record audio"),
      onClick: () => handleSourceOption(SOURCE_RECORD)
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
  const storageSelectLoading = source === SOURCE_STORAGE && storagePanelLoading;
  const storagePanelReady = !storagePanelLoading && !storageError;
  const languageOptions = getSpeechLanguageOptions(getTranslation);

  return (
    <SpeechModal
      className="asr-modal"
      title={getTranslation("Speech recognition")}
      language={getTranslation(selectedLanguage.label)}
      serviceUp={serviceUp}
      baseUrl={asrBaseUrl}
      unavailableTitle={getTranslation("ASR service is unavailable")}
      notRespondingText={getTranslation("The speech recognition service is not responding at")}
      reloadHint={getTranslation(
        "Make sure the speech recognition service for the selected language is running, then reload this dialog"
      )}
      labelStudioPort={selectedLanguage.labelStudioPort}
      onClose={onClose}
      loading={serviceUp === null || storageSelectLoading}
      controls={
        <div className="asr-actions-stack">
          <div className="asr-controls-row">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT_ATTR}
              style={{ display: "none" }}
              onChange={onFilePicked}
            />
            <SelectButton
              className="asr-language-select"
              options={languageOptions}
              value={language}
              disabled={busy}
              onChange={onLanguageChange}
              variant="violet"
              hint={getTranslation(SPEECH_LANGUAGE_HINT)}
            />

            {serviceUp && (
              <>
                <Dropdown
                  className="asr-source-dropdown"
                  disabled={busy}
                  icon={null}
                  trigger={
                    <Button
                      className="lingvo-button-violet asr-action-button"
                      title={getTranslation(
                        "Select an audio file from your computer or storage, or record it with a microphone"
                      )}
                      disabled={busy}
                      loading={storageSelectLoading}
                    >
                      {getTranslation("Select audio")}
                      <Icon name="dropdown" />
                    </Button>
                  }
                  options={sourceOptions}
                  onChange={onSourceOptionSelected}
                />
                {recording ? (
                  <Button
                    className="lingvo-button-redder asr-stop-button"
                    title={getTranslation("Stop recording")}
                    icon
                    labelPosition="left"
                    onClick={stopRecording}
                  >
                    <Icon name="stop" />
                    {`${getTranslation("Stop")} (${formatElapsed(elapsedSec)})`}
                  </Button>
                ) : (
                  <span className="asr-file-name">{fileStatusText}</span>
                )}
                <Button
                  className="lingvo-button-greenest asr-action-button"
                  title={getTranslation("Recognize speech in the selected audio file")}
                  disabled={!file || busy}
                  loading={submitting}
                  onClick={submit}
                >
                  {getTranslation("Recognize")}
                </Button>
              </>
            )}
          </div>

          {serviceUp && source === SOURCE_STORAGE && (
            <div className="asr-storage-panel">
              {storagePanelLoading && <Loader active inline centered content={getTranslation("Loading")} />}
              {!storagePanelLoading && storageError && (
                <Message negative compact>
                  {getGraphQLErrorMessage(storageError) ||
                    `${getTranslation("General error, please contact administrators")}.`}
                </Message>
              )}
              {storagePanelReady && storageAudioEntries.length === 0 && (
                <Message info compact>
                  {getTranslation("No files")}
                </Message>
              )}
              {storagePanelReady && storageAudioEntries.length > 0 && (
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
        </div>
      }
    >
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
              title={getTranslation("Copy the transcription to the clipboard")}
              disabled={!result.text}
              onClick={copyTranscription}
            >
              {getTranslation("Copy transcription")}
            </Button>
            {sentNotice && <span className="asr-sent-notice">{sentNotice}</span>}
          </div>
        </div>
      )}
    </SpeechModal>
  );
};

AsrModal.propTypes = {
  onClose: PropTypes.func.isRequired
};

export default AsrModal;
