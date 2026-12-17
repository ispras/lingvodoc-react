import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Button, Checkbox, Dropdown, Input, Label, Loader, Message, Modal, Segment, Table } from "semantic-ui-react";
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

const entryKey = entry => `${entry.is_dir ? "dir" : "file"}:${entry.name}`;

const getBaseName = name => name.split("/").pop() || name;

const getUploadPath = file => {
  const relativePath = file.webkitRelativePath;
  return relativePath && relativePath.length > 0 ? relativePath : file.name;
};

const UserStorageModal = ({ close }) => {
  const getTranslation = useContext(TranslationContext);
  const selectedLocale = useSelector(state => state.locale.selected);

  const formatDate = useMemo(() => createDateTimeFormatter(selectedLocale), [selectedLocale]);

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);

  const [selectedKeys, setSelectedKeys] = useState([]);
  const [expandedFolders, setExpandedFolders] = useState([]);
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

  const fileCount = useMemo(() => files.filter(entry => !entry.is_dir).length, [files]);
  const folderCount = useMemo(() => files.filter(entry => entry.is_dir).length, [files]);

  const visibleUploadFiles = showAllUploadFiles
    ? uploadFiles
    : uploadFiles.slice(0, MAX_VISIBLE_UPLOAD_FILES);

  useEffect(() => {
    const keys = new Set(files.map(entryKey));
    setSelectedKeys(prev => prev.filter(key => keys.has(key)));
    setExpandedFolders(prev => prev.filter(name => files.some(entry => entry.is_dir && entry.name === name)));
  }, [files]);

  const entryTree = useMemo(() => {
    const children = new Map();

    files.forEach(entry => {
      const parts = entry.name.split("/");
      const parent = parts.length > 1 ? parts.slice(0, -1).join("/") : null;

      if (!children.has(parent)) {
        children.set(parent, []);
      }

      children.get(parent).push(entry);
    });

    children.forEach(list => {
      list.sort((first, second) => {
        if (Boolean(first.is_dir) !== Boolean(second.is_dir)) {
          return first.is_dir ? -1 : 1;
        }
        return first.name.localeCompare(second.name);
      });
    });

    return children;
  }, [files]);

  const visibleEntries = useMemo(() => {
    const result = [];

    const walk = (parent, depth) => {
      const children = entryTree.get(parent) || [];

      children.forEach(entry => {
        result.push({ entry, depth });

        if (entry.is_dir && expandedFolders.includes(entry.name)) {
          walk(entry.name, depth + 1);
        }
      });
    };

    walk(null, 0);

    return result;
  }, [entryTree, expandedFolders]);

  const selectedEntries = useMemo(
    () => files.filter(entry => selectedKeys.includes(entryKey(entry))),
    [files, selectedKeys]
  );

  const toggleSelected = useCallback(key => {
    setSelectedKeys(prev => (prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key]));
  }, []);

  const toggleExpanded = useCallback(folderName => {
    setExpandedFolders(prev =>
      prev.includes(folderName) ? prev.filter(name => name !== folderName) : [...prev, folderName]
    );
  }, []);

  const allSelected = files.length > 0 && files.every(entry => selectedKeys.includes(entryKey(entry)));

  const toggleAll = useCallback(() => {
    setSelectedKeys(allSelected ? [] : files.map(entryKey));
  }, [allSelected, files]);

  const countFilesForEntries = useCallback(
    entries => {
      const fileNames = new Set();

      entries.forEach(entry => {
        if (entry.is_dir) {
          const prefix = `${entry.name}/`;
          files.forEach(file => {
            if (!file.is_dir && file.name.startsWith(prefix)) {
              fileNames.add(file.name);
            }
          });
        } else {
          fileNames.add(entry.name);
        }
      });

      return fileNames.size;
    },
    [files]
  );

  const onUpload = useCallback(async () => {
    if (uploadFiles.length === 0) {
      return;
    }

    setErrorMessage(null);
    setUploading(true);

    try {
      const result = await uploadStorageFiles({
        variables: {
          files: uploadFiles,
          paths: uploadFiles.map(getUploadPath)
        }
      });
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

      if (folderInputRef.current) {
        folderInputRef.current.value = "";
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
    async (name, isDir = false) => {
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
        const baseName = getBaseName(name);

        link.href = objectUrl;
        link.download = isDir ? `${baseName}.zip` : baseName;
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
    async (name, isDir = false) => {
      setErrorMessage(null);
      await downloadOne(name, isDir);
    },
    [downloadOne]
  );

  const onDownloadSelected = useCallback(async () => {
    setErrorMessage(null);

    for (const entry of selectedEntries) {
      await downloadOne(entry.name, Boolean(entry.is_dir));
    }
  }, [downloadOne, selectedEntries]);

  const startDelete = useCallback(() => {
    if (selectedEntries.length === 0) {
      return;
    }

    setErrorMessage(null);
    setConfirmationText("");
    setDeleteTargets({
      files: selectedEntries.filter(entry => !entry.is_dir).map(entry => entry.name),
      directories: selectedEntries.filter(entry => entry.is_dir).map(entry => entry.name),
      fileCount: countFilesForEntries(selectedEntries),
      entryKeys: selectedEntries.map(entryKey)
    });
  }, [countFilesForEntries, selectedEntries]);

  const cancelDelete = useCallback(() => {
    setDeleteTargets(null);
    setConfirmationText("");
  }, []);

  const expectedConfirmation = deleteTargets
    ? `I agree to delete ${deleteTargets.fileCount} ${deleteTargets.fileCount === 1 ? "file" : "files"}`
    : "";

  const confirmDelete = useCallback(async () => {
    if (!deleteTargets || confirmationText !== expectedConfirmation) {
      return;
    }

    setErrorMessage(null);
    setDeleting(true);

    try {
      const result = await deleteStorageFiles({
        variables: {
          names: deleteTargets.files,
          directories: deleteTargets.directories
        }
      });
      const payload = result.data?.delete_user_storage_files;

      if (!payload?.triumph) {
        throw new Error(payload?.message || getTranslation("Remove failed"));
      }

      window.logger.suc(payload.message || getTranslation("Remove successful"));

      const deletedSet = new Set(deleteTargets.entryKeys);
      setSelectedKeys(prev => prev.filter(key => !deletedSet.has(key)));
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
          <Dropdown
            disabled={uploading || deleting}
            icon={{ name: "dropdown", style: { color: "#767676" } }}
            trigger={
              <Button
                content={`${getTranslation("Browse")}...`}
                disabled={uploading || deleting}
                style={{ backgroundColor: "#e0e1e2", color: "#767676" }}
              />
            }
            options={[
              { key: "files", text: getTranslation("Browse files"), value: "files" },
              { key: "folder", text: getTranslation("Browse folder"), value: "folder" }
            ]}
            onChange={(_event, dropdownData) => {
              if (dropdownData.value === "files") {
                fileInputRef.current?.click();
              } else if (dropdownData.value === "folder") {
                folderInputRef.current?.click();
              }
            }}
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
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            style={{ display: "none" }}
            onChange={event => {
              setUploadFiles(Array.from(event.target.files || []));
              setShowAllUploadFiles(false);
            }}
          />
        </div>

        {uploadFiles.length === 0 && (
          <div style={{ marginBottom: "1em" }}>{getTranslation("No file selected")}</div>
        )}
        {uploadFiles.length > 0 && (
          <div style={{ marginBottom: "1em" }}>
            {visibleUploadFiles.map((file, index) => (
              <div key={`${getUploadPath(file)}-${index}`}>{getUploadPath(file)}</div>
            ))}
            <div
              style={{
                marginTop: "0.5em",
                display: "inline-flex",
                flexDirection: "column",
                alignItems: "stretch"
              }}
            >
              {uploadFiles.length > MAX_VISIBLE_UPLOAD_FILES && (
                <Button
                  type="button"
                  basic
                  content={showAllUploadFiles ? getTranslation("See less...") : getTranslation("See more...")}
                  onClick={() => setShowAllUploadFiles(prev => !prev)}
                  style={{ width: "150px", marginBottom: "0.5em" }}
                />
              )}
              <Button
                color="green"
                content={getTranslation("Upload")}
                disabled={uploading || deleting}
                loading={uploading}
                onClick={onUpload}
                style={{ width: "150px" }}
              />
            </div>
          </div>
        )}

        <div style={{ marginBottom: "1em", display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
          <Button
            basic
            icon="download"
            content={`${getTranslation("Download selected")} (${selectedEntries.length})`}
            disabled={
              selectedEntries.length === 0 ||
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
            content={`${getTranslation("Delete selected")} (${selectedEntries.length})`}
            disabled={
              selectedEntries.length === 0 ||
              uploading ||
              deleting ||
              downloadingNames.length > 0 ||
              deleteTargets !== null
            }
            onClick={startDelete}
          />
        </div>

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
                    indeterminate={selectedKeys.length > 0 && !allSelected}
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
              {visibleEntries.map(({ entry, depth }) => (
                <Table.Row key={entryKey(entry)}>
                  <Table.Cell collapsing>
                    <Checkbox
                      checked={selectedKeys.includes(entryKey(entry))}
                      onChange={() => toggleSelected(entryKey(entry))}
                      disabled={deleteTargets !== null || deleting}
                    />
                  </Table.Cell>
                  <Table.Cell>
                    <span
                      style={{
                        paddingLeft: `${depth * 1.5}em`,
                        display: "inline-flex",
                        alignItems: "center"
                      }}
                    >
                      {entry.is_dir && (
                        <Button
                          type="button"
                          basic
                          size="mini"
                          icon={expandedFolders.includes(entry.name) ? "folder open" : "folder"}
                          onClick={() => toggleExpanded(entry.name)}
                          title={getTranslation(
                            expandedFolders.includes(entry.name) ? "Collapse" : "Expand"
                          )}
                          aria-label={getTranslation(
                            expandedFolders.includes(entry.name) ? "Collapse" : "Expand"
                          )}
                          style={{ marginRight: "0.5em" }}
                        />
                      )}
                      <span
                        style={{
                          fontWeight: entry.is_dir ? "bold" : undefined,
                          fontStyle: !entry.is_dir && depth > 0 ? "italic" : undefined,
                          color: entry.is_dir ? "blue" : !entry.is_dir && depth > 0 ? "green" : undefined
                        }}
                        title={entry.name}
                      >
                        {getBaseName(entry.name)}
                      </span>
                    </span>
                  </Table.Cell>
                  <Table.Cell>{formatSize(entry.size)}</Table.Cell>
                  <Table.Cell>{formatDate(entry.last_modified)}</Table.Cell>
                  <Table.Cell>
                    <Button
                      basic
                      size="small"
                      icon="download"
                      content={getTranslation("Download")}
                      loading={downloadingNames.includes(entry.name)}
                      disabled={downloadingNames.length > 0 && !downloadingNames.includes(entry.name)}
                      onClick={() => onDownload(entry.name, Boolean(entry.is_dir))}
                    />
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
        {!loading && !error && files.length > 0 && (
          <div style={{ textAlign: "right", fontStyle: "italic", marginTop: "0.5em" }}>
            {`${getTranslation("Files")}: ${fileCount}, ${getTranslation("Folders")}: ${folderCount}`}
          </div>
        )}
      </Modal.Content>
    </Modal>
  );
};

UserStorageModal.propTypes = {
  close: PropTypes.func.isRequired
};

export default UserStorageModal;
