import React, { useContext, useState, useRef, useEffect } from "react";
import PropTypes from "prop-types";
import { Button, Dropdown, Icon, Loader, Message, Modal, Segment, TextArea } from "semantic-ui-react";

import LabelStudioButton from "components/LabelStudioButton";
import LanguageDropdown from "components/LanguageDropdown";
import TranslationContext from "Layout/TranslationContext";

import "./styles.scss";

/*
 * Endpoints used:
 *   GET  /health -> { status: "ready", device: "cuda" }
 *   GET  /voices -> { speakers: [{ id, name }] }
 *   POST /tts    -> JSON { text, speaker } -> audio/flac
 */

const TTS_BASE_URL = window.TTS_SERVICE_URL || "/tts";

// The port is passed as the first path parameter after /tts and is used by
// nginx to proxy requests to 10.100.194.95:<port>.
const TTS_LANGUAGES = [
  { key: "hy", port: 9000, label: "Armenian", labelStudioPort: 8093 },
  { key: "ka", port: 9001, label: "Georgian", labelStudioPort: 8094 },
  { key: "sah", port: 9002, label: "Yakut", labelStudioPort: 8095 }
];

const HEALTH_POLL_MS = 4000;
const MAX_TEXT_LENGTH = 10000;

const TtsModal = ({ onClose }) => {
  const getTranslation = useContext(TranslationContext);

  const [language, setLanguage] = useState(TTS_LANGUAGES[0].key);
  const [serviceUp, setServiceUp] = useState(null); // null = checking, bool after first response
  const [voices, setVoices] = useState([]);
  const [speaker, setSpeaker] = useState(null);
  const [text, setText] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);

  const audioUrlRef = useRef(null);

  const selectedLanguage = TTS_LANGUAGES.find(l => l.key === language) || TTS_LANGUAGES[0];
  const ttsBaseUrl = `${TTS_BASE_URL}/${selectedLanguage.port}`;

  useEffect(() => {
    let cancelled = false;
    const checkHealth = async () => {
      try {
        const resp = await fetch(`${ttsBaseUrl}/health`, { method: "GET" });
        if (cancelled) return;
        setServiceUp(resp.ok);
        if (resp.ok) {
          const vresp = await fetch(`${ttsBaseUrl}/voices`, { method: "GET" });
          if (cancelled) return;
          if (vresp.ok) {
            const vdata = await vresp.json().catch(() => ({}));
            if (cancelled) return;
            const speakers = Array.isArray(vdata.speakers) ? vdata.speakers : [];
            setVoices(speakers);
            setSpeaker(prev => {
              if (prev !== null && speakers.some(s => s.id === prev)) {
                return prev;
              }
              return speakers.length > 0 ? speakers[0].id : null;
            });
          }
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
  }, [ttsBaseUrl]);

  useEffect(() => {
    return () => {
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  const setAudio = blob => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    const url = URL.createObjectURL(blob);
    audioUrlRef.current = url;
    setAudioUrl(url);
  };

  const onLanguageChange = (e, { value }) => {
    if (value === language) return;
    setLanguage(value);
    setServiceUp(null);
    setVoices([]);
    setSpeaker(null);
    setErrorMessage(null);
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    setAudioUrl(null);
  };

  const submit = async () => {
    if (!text.trim()) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const resp = await fetch(`${ttsBaseUrl}/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.trim(), speaker })
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        const detail =
          typeof data.detail === "string"
            ? data.detail
            : Array.isArray(data.detail)
              ? data.detail.map(d => d.msg).join("; ")
              : null;
        setErrorMessage(detail || `${getTranslation("Synthesis failed")} (HTTP ${resp.status})`);
        return;
      }
      const blob = await resp.blob();
      setAudio(blob);
    } catch (e) {
      setErrorMessage(getTranslation("Could not reach the TTS service") + ".");
    } finally {
      setSubmitting(false);
    }
  };

  const voiceOptions = voices.map(v => ({ key: v.id, value: v.id, text: v.name }));

  return (
    <Modal open dimmer closeIcon onClose={onClose} className="lingvo-modal2 tts-modal">
      <Modal.Header>
        {`${getTranslation("Speech synthesis")} (${getTranslation(selectedLanguage.label)})`}
      </Modal.Header>
      <Modal.Content>
        <div className="tts-fields-grid">
          <div className="tts-select-row">
            <span className="tts-field-label">{getTranslation("Language")}:</span>
            <LanguageDropdown
              className="tts-language-select"
              languages={TTS_LANGUAGES}
              value={language}
              disabled={submitting}
              onChange={onLanguageChange}
            />
          </div>
          {serviceUp && (
            <div className="tts-select-row">
              <span className="tts-field-label">{getTranslation("Voice")}</span>
              <Dropdown
                selection
                options={voiceOptions}
                value={speaker}
                onChange={(e, { value }) => setSpeaker(value)}
                disabled={voiceOptions.length === 0}
              />
            </div>
          )}
        </div>

        {serviceUp === null && (
          <Segment basic>
            <Loader active inline="centered" />
          </Segment>
        )}

        {serviceUp === false && (
          <Message warning>
            <Message.Header>{getTranslation("TTS service is unavailable")}</Message.Header>
            <p>
              {getTranslation("The speech synthesis service is not responding at")}{" "}
              <code>{ttsBaseUrl}</code>.{" "}
              {getTranslation(
                "Make sure the speech synthesis service for the selected language is running, then reload this dialog"
              ) + "."}
            </p>
          </Message>
        )}

        {serviceUp && (
          <div>
            <div className="tts-field-row">
              <TextArea
                className="tts-text-input"
                rows={5}
                maxLength={MAX_TEXT_LENGTH}
                placeholder={getTranslation("Enter text to synthesize") + "…"}
                value={text}
                onChange={e => setText(e.target.value)}
              />
            </div>
            <div className="tts-char-count">
              {text.length} / {MAX_TEXT_LENGTH}
            </div>

            <div className="tts-field-row">
              <Button
                className="lingvo-button-greenest"
                disabled={!text.trim() || submitting || speaker === null}
                loading={submitting}
                onClick={submit}
              >
                {getTranslation("Synthesize")}
              </Button>
            </div>

            {errorMessage && (
              <Message negative compact>
                {errorMessage}
              </Message>
            )}

            {audioUrl && (
              <div className="tts-result">
                <audio controls src={audioUrl} className="tts-audio" />
                <div className="tts-actions-row">
                  <a href={audioUrl} download="speech.flac">
                    <Button className="lingvo-button-violet" icon labelPosition="left">
                      <Icon name="download" />
                      {getTranslation("Download FLAC")}
                    </Button>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal.Content>
      <Modal.Actions>
        <div className="tts-modal-actions">
          <LabelStudioButton port={selectedLanguage.labelStudioPort} />
          <Button className="lingvo-button-basic-black" onClick={onClose}>
            {getTranslation("Close")}
          </Button>
        </div>
      </Modal.Actions>
    </Modal>
  );
};

TtsModal.propTypes = {
  onClose: PropTypes.func.isRequired
};

export default TtsModal;
