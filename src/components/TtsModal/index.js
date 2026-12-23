import React, { useContext, useEffect, useRef, useState } from "react";
import { Button, Icon, Message, TextArea } from "semantic-ui-react";
import PropTypes from "prop-types";

import SpeechModal, {
  getSpeechLanguage,
  getSpeechLanguageOptions,
  SelectButton,
  SPEECH_LANGUAGE_HINT,
  SPEECH_LANGUAGES,
  useServiceHealth
} from "components/SpeechModal";
import TranslationContext from "Layout/TranslationContext";

import "./styles.scss";

/*
 * Endpoints used:
 *   GET  /health -> { status: "ready", device: "cuda" }
 *   GET  /voices -> { speakers: [{ id, name }] }
 *   POST /tts    -> JSON { text, speaker } -> audio/flac
 */

const TTS_BASE_URL = window.TTS_SERVICE_URL || "/tts";

const MAX_TEXT_LENGTH = 10000;

const TtsModal = ({ onClose }) => {
  const getTranslation = useContext(TranslationContext);

  const [language, setLanguage] = useState(SPEECH_LANGUAGES[0].key);
  const [voices, setVoices] = useState([]);
  const [speaker, setSpeaker] = useState(null);
  const [text, setText] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);

  const audioUrlRef = useRef(null);

  const selectedLanguage = getSpeechLanguage(language);
  const ttsBaseUrl = `${TTS_BASE_URL}/${selectedLanguage.ttsPort}`;

  const [serviceUp, setServiceUp] = useServiceHealth(ttsBaseUrl, async isCancelled => {
    const voicesResponse = await fetch(`${ttsBaseUrl}/voices`, { method: "GET" });
    if (isCancelled() || !voicesResponse.ok) return;

    const voicesData = await voicesResponse.json().catch(() => ({}));
    if (isCancelled()) return;

    const speakers = Array.isArray(voicesData.speakers) ? voicesData.speakers : [];
    setVoices(speakers);
    setSpeaker(prev => {
      if (prev !== null && speakers.some(s => s.id === prev)) {
        return prev;
      }
      return speakers.length > 0 ? speakers[0].id : null;
    });
  });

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
  const languageOptions = getSpeechLanguageOptions(getTranslation);

  return (
    <SpeechModal
      className="tts-modal"
      title={getTranslation("Speech synthesis")}
      language={getTranslation(selectedLanguage.label)}
      serviceUp={serviceUp}
      baseUrl={ttsBaseUrl}
      unavailableTitle={getTranslation("TTS service is unavailable")}
      notRespondingText={getTranslation("The speech synthesis service is not responding at")}
      reloadHint={getTranslation(
        "Make sure the speech synthesis service for the selected language is running, then reload this dialog"
      )}
      labelStudioPort={selectedLanguage.labelStudioPort}
      onClose={onClose}
      controls={
        <div className="tts-controls">
          <SelectButton
            className="tts-language-select"
            options={languageOptions}
            value={language}
            disabled={submitting}
            onChange={onLanguageChange}
            variant="violet"
            hint={getTranslation(SPEECH_LANGUAGE_HINT)}
          />
          {serviceUp && (
            <>
              <SelectButton
                className="tts-voice-select"
                options={voiceOptions}
                value={speaker}
                disabled={voiceOptions.length === 0}
                onChange={(e, { value }) => setSpeaker(value)}
                variant="gray"
                hint={getTranslation("Select the voice for speech synthesis")}
              />
              <Button
                className="lingvo-button-greenest tts-synthesize-button"
                title={getTranslation("Generate audio from the text")}
                disabled={!text.trim() || submitting || speaker === null}
                loading={submitting}
                onClick={submit}
              >
                {getTranslation("Synthesize")}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div>
        <div className="tts-field-row">
          <TextArea
            className="tts-text-input"
            title={getTranslation("Enter the text to synthesize (up to 10000 characters)")}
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
                <Button
                  className="lingvo-button-violet"
                  title={getTranslation("Download the synthesized audio")}
                  icon
                  labelPosition="left"
                >
                  <Icon name="download" />
                  {getTranslation("Download FLAC")}
                </Button>
              </a>
            </div>
          </div>
        )}
      </div>
    </SpeechModal>
  );
};

TtsModal.propTypes = {
  onClose: PropTypes.func.isRequired
};

export default TtsModal;
