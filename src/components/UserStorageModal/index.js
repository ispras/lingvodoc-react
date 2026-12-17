import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Button, Checkbox, Input, Label, Loader, Message, Modal, Segment, Table } from "semantic-ui-react";
import { useMutation, useQuery } from "@apollo/client";
import PropTypes from "prop-types";

import {
  deleteUserStorageFilesMutation,
  queryUserStorage,
  uploadUserStorageFilesMutation
} from "backend";
// eslint-disable-next-line import/no-unresolved
import config from "config";
import TranslationContext from "Layout/TranslationContext";

const formatSize = size => {
  if (size === null || size === undefined) {
    return "";
  }

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Number(size);
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${unitIndex === 0 ? value : value.toFixed(1)} ${units[unitIndex]}`;
};

const MAX_VISIBLE_UPLOAD_FILES = 5;

const DATE_LOCALES = {
  ru: "ru-RU",
  en: "en-US",
  fi: "fi-FI",
  fr: "fr-FR",
  de: "de-DE"
};

const parseStorageDate = value => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  let date;

  if (typeof value === "number") {
    date = new Date(value < 1e12 ? value * 1000 : value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    const hasTimeZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
    date = new Date(hasTimeZone ? trimmed : `${trimmed}Z`);
  } else {
    date = new Date(value);
  }

  return Number.isNaN(date.getTime()) ? null : date;
};

const createDateTimeFormatter = selectedLocale => {
  const localeTag =
    DATE_LOCALES[selectedLocale?.shortcut] ||
    selectedLocale?.shortcut ||
    (typeof navigator !== "undefined" && navigator.language) ||
    "en-US";

  let formatter = null;

  try {
    formatter = new Intl.DateTimeFormat(localeTag, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
  } catch (e) {
    formatter = null;
  }

  return value => {
    const date = parseStorageDate(value);
    if (!date) {
      return "";
    }

    try {
      if (formatter) {
        return formatter.format(date);
      }
      return date.toLocaleString(localeTag, { hour12: false });
    } catch (e) {
      return date.toLocaleString(undefined, { hour12: false });
    }
  };
};

const getGraphQLErrorMessage = error =>
  error?.graphQLErrors?.[0]?.message || error?.message || undefined;

const UserStorageModal = ({ close }) => {
  const getTranslation = useContext(TranslationContext);
  const selectedLocale = useSelector(state => state.locale.selected);

  const formatDate = useMemo(() => createDateTimeFormatter(selectedLocale), [selectedLocale]);

  const fileInputRef = useRef(null);

  const [selectedNames, setSelectedNames] = useState([]);
  const [uploadFiles, setUploadFiles] = useState([]);
  const [showAllUploadFiles, setShowAllUploadFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingNames, setDownloadingNames] = useState([]);
  const [deleteTargets, setDeleteTargets] = useState(null);
  const [confirmationText, setConfirmationText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  const { data, error, loading, refetch } = useQuery(queryUserStorage, { fetchPolicy: "network-only" });
  const [uploadStorageFiles] = useMutation(uploadUserStorageFilesMutation);
  const [deleteStorageFiles] = useMutation(deleteUserStorageFilesMutation);

  const files = useMemo(
    () => (data?.user_storage || []).filter(file => file.name.split("/").pop() !== ".empty"),
    [data]
  );
  const visibleUploadFiles = showAllUploadFiles
    ? uploadFiles
    : uploadFiles.slice(0, MAX_VISIBLE_UPLOAD_FILES);

  useEffect(() => {
    setSelectedNames(prev => prev.filter(name => files.some(file => file.name === name)));
  }, [files]);

  const toggleSelected = useCallback(name => {
    setSelectedNames(prev => (prev.includes(name) ? prev.filter(item => item !== name) : [...prev, name]));
  }, []);

  const allSelected = files.length > 0 && files.every(file => selectedNames.includes(file.name));

  const toggleAll = useCallback(() => {
    setSelectedNames(allSelected ? [] : files.map(file => file.name));
  }, [allSelected, files]);

  const onUpload = useCallback(async () => {
    if (uploadFiles.length === 0) {
      return;
    }

    setErrorMessage(null);
    setUploading(true);

    try {
      const result = await uploadStorageFiles({ variables: { files: uploadFiles } });
      const payload = result.data?.upload_user_storage_files;

      if (!payload?.triumph) {
        await refetch();
        throw new Error(payload?.message || getTranslation("Upload failed"));
      }

      window.logger.suc(payload.message || getTranslation("Upload successful"));
      setUploadFiles([]);
      setShowAllUploadFiles(false);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await refetch();
    } catch (e) {
      const message = getGraphQLErrorMessage(e) || getTranslation("Upload failed");
      setErrorMessage(message);
    } finally {
      setUploading(false);
    }
  }, [getTranslation, refetch, uploadFiles, uploadStorageFiles]);

  const downloadOne = useCallback(
    async name => {
      setDownloadingNames(prev => (prev.includes(name) ? prev : [...prev, name]));

      try {
        const response = await fetch(
          `${config.apiUrl}/user_storage/download?name=${encodeURIComponent(name)}`,
          { credentials: "include" }
        );

        if (!response.ok) {
          let message = getTranslation("Download failed");

          try {
            const errorData = await response.json();
            if (errorData?.error) {
              message = errorData.error;
            }
          } catch (e) {
            // Response is not JSON.
          }

          throw new Error(message);
        }

        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = objectUrl;
        link.download = name.split("/").pop() || name;
        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(objectUrl), 0);

        return true;
      } catch (e) {
        setErrorMessage(e?.message || getTranslation("Download failed"));
        return false;
      } finally {
        setDownloadingNames(prev => prev.filter(item => item !== name));
      }
    },
    [getTranslation]
  );

  const onDownload = useCallback(
    async name => {
      setErrorMessage(null);
      await downloadOne(name);
    },
    [downloadOne]
  );

  const onDownloadSelected = useCallback(async () => {
    setErrorMessage(null);

    const names = selectedNames.filter(name => files.some(file => file.name === name));

    for (const name of names) {
      await downloadOne(name);
    }
  }, [downloadOne, files, selectedNames]);

  const startDelete = useCallback(() => {
    if (selectedNames.length === 0) {
      return;
    }

    setErrorMessage(null);
    setConfirmationText("");
    setDeleteTargets([...selectedNames]);
  }, [selectedNames]);

  const cancelDelete = useCallback(() => {
    setDeleteTargets(null);
    setConfirmationText("");
  }, []);

  const expectedConfirmation = deleteTargets
    ? `I agree to delete ${deleteTargets.length} ${deleteTargets.length === 1 ? "file" : "files"}`
    : "";

  const confirmDelete = useCallback(async () => {
    if (!deleteTargets || confirmationText !== expectedConfirmation) {
      return;
    }

    setErrorMessage(null);
    setDeleting(true);

    try {
      const result = await deleteStorageFiles({ variables: { names: deleteTargets } });
      const payload = result.data?.delete_user_storage_files;

      if (!payload?.triumph) {
        throw new Error(payload?.message || getTranslation("Remove failed"));
      }

      window.logger.suc(payload.message || getTranslation("Remove successful"));

      const deletedSet = new Set(deleteTargets);
      setSelectedNames(prev => prev.filter(name => !deletedSet.has(name)));
      setDeleteTargets(null);
      setConfirmationText("");

      await refetch();
    } catch (e) {
      setErrorMessage(getGraphQLErrorMessage(e) || getTranslation("Remove failed"));
    } finally {
      setDeleting(false);
    }
  }, [confirmationText, deleteStorageFiles, deleteTargets, expectedConfirmation, getTranslation, refetch]);

  return (
    <Modal open className="lingvo-modal2" closeIcon onClose={close} size="large" dimmer="blurring">
      <Modal.Header>{getTranslation("My storage")}</Modal.Header>
      <Modal.Content scrolling>
        {errorMessage && (
          <Message negative onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Message>
        )}

        {deleteTargets && (
          <Segment color="red">
            <p>
              {getTranslation("To confirm deletion, type")}{" "}
              <Label basic color="red">
                {expectedConfirmation}
              </Label>
            </p>
            <Input
              fluid
              autoFocus
              value={confirmationText}
              placeholder={expectedConfirmation}
              onChange={event => setConfirmationText(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && confirmationText === expectedConfirmation && !deleting) {
                  event.preventDefault();
                  confirmDelete();
                }
              }}
              style={{ marginBottom: "0.75em" }}
              disabled={deleting}
            />
            <Button
              negative
              content={getTranslation("Delete")}
              disabled={confirmationText !== expectedConfirmation || deleting}
              loading={deleting}
              onClick={confirmDelete}
            />
            <Button content={getTranslation("Cancel")} disabled={deleting} onClick={cancelDelete} />
          </Segment>
        )}

        <div style={{ marginBottom: "1em" }}>
          <Button
            content={`${getTranslation("Browse")}...`}
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || deleting}
            style={{ marginRight: "0.5em" }}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={event => {
              setUploadFiles(Array.from(event.target.files || []));
              setShowAllUploadFiles(false);
            }}
          />
          <Button
            color="green"
            content={getTranslation("Upload")}
            disabled={uploadFiles.length === 0 || uploading || deleting}
            loading={uploading}
            onClick={onUpload}
            style={{ marginRight: "1em" }}
          />
          <Button
            basic
            icon="download"
            content={`${getTranslation("Download selected")} (${selectedNames.length})`}
            disabled={
              selectedNames.length === 0 ||
              uploading ||
              deleting ||
              downloadingNames.length > 0 ||
              deleteTargets !== null
            }
            onClick={onDownloadSelected}
            style={{ marginRight: "0.5em" }}
          />
          <Button
            negative
            icon="trash"
            content={`${getTranslation("Delete selected")} (${selectedNames.length})`}
            disabled={
              selectedNames.length === 0 ||
              uploading ||
              deleting ||
              downloadingNames.length > 0 ||
              deleteTargets !== null
            }
            onClick={startDelete}
          />
        </div>

        {uploadFiles.length === 0 && (
          <div style={{ marginBottom: "1em" }}>{getTranslation("No file selected")}</div>
        )}
        {uploadFiles.length > 0 && (
          <div style={{ marginBottom: "1em" }}>
            {visibleUploadFiles.map((file, index) => (
              <div key={`${file.name}-${index}`}>{file.name}</div>
            ))}
            {uploadFiles.length > MAX_VISIBLE_UPLOAD_FILES && (
              <Button
                type="button"
                basic
                size="mini"
                content={showAllUploadFiles ? getTranslation("See less...") : getTranslation("See more...")}
                onClick={() => setShowAllUploadFiles(prev => !prev)}
                style={{ marginTop: "0.25em" }}
              />
            )}
          </div>
        )}

        {loading && <Loader active inline centered content={getTranslation("Loading")} />}
        {error && (
          <Message negative>{`${getTranslation("General error, please contact administrators")}.`}</Message>
        )}
        {!loading && !error && files.length === 0 && <Message info>{getTranslation("No files")}</Message>}
        {!loading && !error && files.length > 0 && (
          <Table celled compact>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell collapsing>
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedNames.length > 0 && !allSelected}
                    onChange={toggleAll}
                    disabled={deleteTargets !== null || deleting}
                  />
                </Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Name")}</Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Size")}</Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Last modified at")}</Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Download")}</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {files.map(file => (
                <Table.Row key={file.name}>
                  <Table.Cell collapsing>
                    <Checkbox
                      checked={selectedNames.includes(file.name)}
                      onChange={() => toggleSelected(file.name)}
                      disabled={deleteTargets !== null || deleting}
                    />
                  </Table.Cell>
                  <Table.Cell>{file.name}</Table.Cell>
                  <Table.Cell>{formatSize(file.size)}</Table.Cell>
                  <Table.Cell>{formatDate(file.last_modified)}</Table.Cell>
                  <Table.Cell>
                    <Button
                      basic
                      size="small"
                      icon="download"
                      content={getTranslation("Download")}
                      loading={downloadingNames.includes(file.name)}
                      disabled={downloadingNames.length > 0 && !downloadingNames.includes(file.name)}
                      onClick={() => onDownload(file.name)}
                    />
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Modal.Content>
    </Modal>
  );
};

UserStorageModal.propTypes = {
  close: PropTypes.func.isRequired
};

export default UserStorageModal;
