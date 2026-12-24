import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Dropdown, Loader, Message, Modal, Segment } from "semantic-ui-react";
import PropTypes from "prop-types";

import TranslationContext from "Layout/TranslationContext";

import screamingHeadIcon from "../../images/screaming_head.svg";

import "./styles.scss";

export const SPEECH_LANGUAGES = [
  {
    key: "hy",
    label: "Armenian",
    labelStudioPort: 8093,
    asrPort: 8000,
    ttsPort: 9000,
    storageFolder: "armenian"
  },
  {
    key: "ka",
    label: "Georgian",
    labelStudioPort: 8094,
    asrPort: 8001,
    ttsPort: 9001,
    storageFolder: "georgian"
  },
  {
    key: "sah",
    label: "Yakut",
    labelStudioPort: 8095,
    asrPort: 8002,
    ttsPort: 9002,
    storageFolder: "sakha"
  }
];

export const HEALTH_POLL_MS = 4000;

export const SPEECH_LANGUAGE_HINT = "Select the language for speech processing";

export const getSpeechLanguage = languageKey =>
  SPEECH_LANGUAGES.find(language => language.key === languageKey) || SPEECH_LANGUAGES[0];

export const getSpeechLanguageOptions = getTranslation =>
  SPEECH_LANGUAGES.map(({ key, label }) => ({
    key,
    value: key,
    text: getTranslation(label)
  }));

export const useServiceHealth = (baseUrl, onHealthy) => {
  const [serviceUp, setServiceUp] = useState(null);
  const onHealthyRef = useRef(onHealthy);

  useEffect(() => {
    onHealthyRef.current = onHealthy;
  });

  useEffect(() => {
    let cancelled = false;

    const checkHealth = async () => {
      try {
        const response = await fetch(`${baseUrl}/health`, { method: "GET" });
        if (cancelled) {
          return;
        }

        setServiceUp(response.ok);

        if (response.ok && onHealthyRef.current) {
          await onHealthyRef.current(baseUrl, () => cancelled);
        }
      } catch (e) {
        if (!cancelled) {
          setServiceUp(false);
        }
      }
    };

    checkHealth();
    const timer = setInterval(checkHealth, HEALTH_POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [baseUrl]);

  return [serviceUp, setServiceUp];
};

export const useSpeechService = (baseUrlPrefix, portField, onHealthy) => {
  const [language, setLanguage] = useState(SPEECH_LANGUAGES[0].key);
  const selectedLanguage = getSpeechLanguage(language);
  const baseUrl = `${baseUrlPrefix}/${selectedLanguage[portField]}`;
  const [serviceUp, setServiceUp] = useServiceHealth(baseUrl, onHealthy);

  const selectLanguage = value => {
    if (value === language) {
      return false;
    }

    setLanguage(value);
    setServiceUp(null);
    return true;
  };

  return { language, selectedLanguage, baseUrl, serviceUp, selectLanguage };
};

// Public Label Studio projects pages, opened in a new browser tab.
const LABEL_STUDIO_ORIGIN = "http://83.149.198.244";

// Requests go through the same-origin proxy (nginx / webpack dev server) to avoid
// mixed-content blocking when the app itself is served over HTTPS.
const LABEL_STUDIO_PROXY_BASE = "/labelstudio";

const getLabelStudioUrl = port =>
  port ? `${LABEL_STUDIO_ORIGIN}:${port}/projects?page=1` : null;

const LabelStudioButton = ({ port }) => {
  const getTranslation = useContext(TranslationContext);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    setAvailable(false);
    if (!port) return undefined;

    let cancelled = false;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    const check = async () => {
      try {
        const resp = await fetch(`${LABEL_STUDIO_PROXY_BASE}/${port}/api/projects`, {
          signal: controller ? controller.signal : undefined
        });
        if (!resp.ok) return;
        const data = await resp.json().catch(() => null);
        const count =
          data && typeof data.count === "number"
            ? data.count
            : data && Array.isArray(data.results)
              ? data.results.length
              : 0;
        if (!cancelled) setAvailable(count > 0);
      } catch (e) {
        // Link is unreachable or the request was aborted: keep the button disabled.
      }
    };
    check();

    return () => {
      cancelled = true;
      if (controller) controller.abort();
    };
  }, [port]);

  const labelStudioUrl = getLabelStudioUrl(port);

  const openLabelStudio = () => {
    if (!labelStudioUrl || !available) return;
    window.open(labelStudioUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <Button
      className="label-studio-button"
      title={getTranslation("Open Label Studio projects")}
      disabled={!available}
      onClick={openLabelStudio}
    >
      {getTranslation("Label Studio")}
    </Button>
  );
};

LabelStudioButton.propTypes = {
  port: PropTypes.number
};

LabelStudioButton.defaultProps = {
  port: null
};

// All option labels share one grid cell: hidden copies size the button to the
// longest label, so the control and its menu keep a stable width.
export const SelectButton = ({ className, options, value, disabled, onChange, variant, hint }) => (
  <Dropdown
    className={["lingvo-select-button", variant && `lingvo-select-button_${variant}`, className]
      .filter(Boolean)
      .join(" ")}
    selection
    compact
    options={options}
    value={value}
    disabled={disabled}
    title={hint}
    onChange={onChange}
    trigger={
      <span className="lingvo-select-button-trigger">
        {options.map(option => (
          <span
            key={option.key}
            className={
              option.value === value ? "lingvo-select-button-value" : "lingvo-select-button-sizer"
            }
            aria-hidden={option.value === value ? undefined : true}
          >
            {option.text}
          </span>
        ))}
      </span>
    }
  />
);

SelectButton.propTypes = {
  className: PropTypes.string,
  options: PropTypes.arrayOf(
    PropTypes.shape({
      key: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      text: PropTypes.string
    })
  ).isRequired,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  disabled: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  variant: PropTypes.oneOf(["violet", "gray"]),
  hint: PropTypes.string
};

SelectButton.defaultProps = {
  className: undefined,
  value: null,
  disabled: false,
  variant: undefined,
  hint: undefined
};

export const SpeechLanguageSelect = ({ className, language, disabled, onChange }) => {
  const getTranslation = useContext(TranslationContext);

  return (
    <SelectButton
      className={className}
      options={getSpeechLanguageOptions(getTranslation)}
      value={language}
      disabled={disabled}
      onChange={onChange}
      variant="violet"
      hint={getTranslation(SPEECH_LANGUAGE_HINT)}
    />
  );
};

SpeechLanguageSelect.propTypes = {
  className: PropTypes.string,
  language: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onChange: PropTypes.func.isRequired
};

SpeechLanguageSelect.defaultProps = {
  className: undefined,
  disabled: false
};

const SpeechModal = ({
  className,
  title,
  language,
  serviceUp,
  baseUrl,
  unavailableTitle,
  notRespondingText,
  reloadHint,
  labelStudioPort,
  onClose,
  controls,
  children,
  loading
}) => {
  const getTranslation = useContext(TranslationContext);
  const contentRef = useRef(null);
  const lastHeightRef = useRef(null);

  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) {
      return;
    }

    if (loading) {
      if (lastHeightRef.current !== null) {
        element.style.height = `${lastHeightRef.current}px`;
        element.style.overflow = "hidden";
      }
      return;
    }

    element.style.height = "";
    element.style.overflow = "";
    lastHeightRef.current = element.offsetHeight;
  });

  return (
    <Modal open dimmer closeIcon onClose={onClose} className={`lingvo-modal2 ${className}`}>
      <Modal.Header>
        <span className="speech-modal-header">
          <img
            src={screamingHeadIcon}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="speech-modal-header_icon"
          />
          <span>{`${title} (${language})`}</span>
        </span>
      </Modal.Header>
      <Modal.Content>
        <div className="speech-modal-content" ref={contentRef}>
          {controls}

          {serviceUp === null && (
            <Segment basic>
              <Loader active inline="centered" />
            </Segment>
          )}

          {serviceUp === false && (
            <Message warning>
              <Message.Header>{unavailableTitle}</Message.Header>
              <p>
                {notRespondingText} <code>{baseUrl}</code>. {reloadHint}.
              </p>
            </Message>
          )}

          {serviceUp && children}
        </div>
      </Modal.Content>
      <Modal.Actions>
        <div className="speech-modal-actions">
          <LabelStudioButton port={labelStudioPort} />
          <Button
            className="lingvo-button-basic-black"
            title={getTranslation("Close the dialog")}
            onClick={onClose}
          >
            {getTranslation("Close")}
          </Button>
        </div>
      </Modal.Actions>
    </Modal>
  );
};

SpeechModal.propTypes = {
  className: PropTypes.string,
  title: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  serviceUp: PropTypes.bool,
  baseUrl: PropTypes.string.isRequired,
  unavailableTitle: PropTypes.string.isRequired,
  notRespondingText: PropTypes.string.isRequired,
  reloadHint: PropTypes.string.isRequired,
  labelStudioPort: PropTypes.number.isRequired,
  onClose: PropTypes.func.isRequired,
  controls: PropTypes.node,
  children: PropTypes.node,
  loading: PropTypes.bool
};

SpeechModal.defaultProps = {
  className: "",
  serviceUp: null,
  controls: null,
  children: null,
  loading: false
};

export default SpeechModal;
