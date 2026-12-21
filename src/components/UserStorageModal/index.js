import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Button, Checkbox, Dropdown, Input, Label, Loader, Message, Modal, Segment, Table } from "semantic-ui-react";
import { useMutation, useQuery } from "@apollo/client";
import PropTypes from "prop-types";

import {
  createUserStoragePublicLinkMutation,
  deleteUserStorageFilesMutation,
  queryUserStorage,
  queryUserStorageOwners,
  uploadUserStorageFilesMutation
} from "backend";
import TranslationContext from "Layout/TranslationContext";
import {
  buildUserStoragePublicLink,
  copyTextToClipboard,
  downloadUserStorageFile,
  formatStorageDate,
  formatStorageSize as formatSize,
  getGraphQLErrorMessage,
  getStorageBaseName as getBaseName,
  getUserStorageDownloadLink,
  getUserStorageFileUrl,
  splitUploadBatches
} from "utils/userStorage";

import tableBackground from "../../images/book_stacks_gray.svg";

const BOOK_STACKS_TILE_ASPECT = 600 / 220;
const CONTENT_COLUMN_CELL_STYLE = { paddingLeft: "1.25em", paddingRight: "1.25em" };

const MAX_VISIBLE_UPLOAD_FILES = 5;

const entryKey = entry => `${entry.is_dir ? "dir" : "file"}:${entry.name}`;

const getParentName = name => {
  const index = name.lastIndexOf("/");
  return index === -1 ? null : name.slice(0, index);
};

const getUploadPath = file => {
  const relativePath = file.webkitRelativePath;
  return relativePath && relativePath.length > 0 ? relativePath : file.name;
};

const UserStorageModal = ({ close }) => {
  const getTranslation = useContext(TranslationContext);
  const user = useSelector(state => state.user.user) || {};
  const isAdmin = user.id === 1;

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const stacksAreaRef = useRef(null);
  const ownerSelectorRef = useRef(null);

  const [stackTiles, setStackTiles] = useState({ count: 0, itemHeight: 0 });

  const [selectedKeys, setSelectedKeys] = useState([]);
  const [expandedFolders, setExpandedFolders] = useState([]);
  const [uploadFiles, setUploadFiles] = useState([]);
  const [showAllUploadFiles, setShowAllUploadFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [downloadingNames, setDownloadingNames] = useState([]);
  const [deleteTargets, setDeleteTargets] = useState(null);
  const [confirmationText, setConfirmationText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [publicLink, setPublicLink] = useState(null);
  const [creatingLinkName, setCreatingLinkName] = useState(null);
  const [selectedOwnerLogin, setSelectedOwnerLogin] = useState(null);
  const [ownerSelectorWidth, setOwnerSelectorWidth] = useState(0);
  const [openFileMenuKey, setOpenFileMenuKey] = useState(null);

  const targetOwnerLogin =
    isAdmin && selectedOwnerLogin && selectedOwnerLogin !== user.login ? selectedOwnerLogin : null;
  const isOwnStorage = !targetOwnerLogin;

  const { data: ownersData, loading: ownersLoading } = useQuery(queryUserStorageOwners, {
    skip: !isAdmin,
    fetchPolicy: "network-only"
  });

  const { data, error, loading, refetch } = useQuery(queryUserStorage, {
    variables: { login: targetOwnerLogin },
    fetchPolicy: "network-only"
  });
  const [uploadStorageFiles] = useMutation(uploadUserStorageFilesMutation);
  const [deleteStorageFiles] = useMutation(deleteUserStorageFilesMutation);
  const [createStoragePublicLink] = useMutation(createUserStoragePublicLinkMutation);

  const storageOwnerLogins = useMemo(() => {
    const logins = ownersData?.user_storage_owners || [];

    if (user.login && !logins.includes(user.login)) {
      return [user.login, ...logins];
    }

    return logins;
  }, [ownersData, user.login]);

  const storageOwnerOptions = useMemo(
    () => storageOwnerLogins.map(login => ({ key: login, value: login, text: login })),
    [storageOwnerLogins]
  );

  const onStorageOwnerChange = useCallback((_event, dropdownData) => {
    setSelectedOwnerLogin(dropdownData.value);
    setSelectedKeys([]);
    setExpandedFolders([]);
    setUploadFiles([]);
    setShowAllUploadFiles(false);
    setDeleteTargets(null);
    setConfirmationText("");
    setPublicLink(null);
    setErrorMessage(null);
    setOpenFileMenuKey(null);
  }, []);

  const files = useMemo(
    () => (data?.user_storage || []).filter(file => getBaseName(file.name) !== ".empty"),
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

  useEffect(() => {
    const area = stacksAreaRef.current;

    if (!area) {
      return undefined;
    }

    const updateStackTiles = () => {
      const { width, height } = area.getBoundingClientRect();

      if (width <= 0 || height <= 0) {
        setStackTiles({ count: 0, itemHeight: 0 });
        return;
      }

      const naturalTileWidth = height * BOOK_STACKS_TILE_ASPECT;
      const count = Math.floor(width / naturalTileWidth);

      if (count >= 1) {
        setStackTiles({ count, itemHeight: height });
      } else {
        setStackTiles({ count: 1, itemHeight: Math.min(height, width / BOOK_STACKS_TILE_ASPECT) });
      }
    };

    updateStackTiles();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateStackTiles);
      observer.observe(area);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", updateStackTiles);
    return () => window.removeEventListener("resize", updateStackTiles);
  }, [targetOwnerLogin]);

  useEffect(() => {
    const element = ownerSelectorRef.current;

    if (!element) {
      setOwnerSelectorWidth(0);
      return undefined;
    }

    const updateOwnerSelectorWidth = () => {
      setOwnerSelectorWidth(element.getBoundingClientRect().width);
    };

    updateOwnerSelectorWidth();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateOwnerSelectorWidth);
      observer.observe(element);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", updateOwnerSelectorWidth);
    return () => window.removeEventListener("resize", updateOwnerSelectorWidth);
  }, [isAdmin, targetOwnerLogin, user.login]);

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

  const entriesByName = useMemo(() => {
    const map = new Map();
    files.forEach(entry => map.set(entry.name, entry));
    return map;
  }, [files]);

  const descendantsByFolder = useMemo(() => {
    const result = new Map();

    const collect = folderName => {
      const children = entryTree.get(folderName) || [];
      const descendants = [];

      children.forEach(child => {
        descendants.push(child);
        if (child.is_dir) {
          descendants.push(...collect(child.name));
        }
      });

      result.set(folderName, descendants);
      return descendants;
    };

    files.filter(entry => entry.is_dir).forEach(entry => collect(entry.name));

    return result;
  }, [entryTree, files]);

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

  const isEntryChecked = useCallback(
    entry => {
      const key = entryKey(entry);
      if (!entry.is_dir) {
        return selectedKeys.includes(key);
      }

      const descendants = descendantsByFolder.get(entry.name) || [];
      if (descendants.length === 0) {
        return selectedKeys.includes(key);
      }

      return descendants.every(child => selectedKeys.includes(entryKey(child)));
    },
    [descendantsByFolder, selectedKeys]
  );

  const isEntryIndeterminate = useCallback(
    entry => {
      if (!entry.is_dir) {
        return false;
      }

      const descendants = descendantsByFolder.get(entry.name) || [];
      if (descendants.length === 0) {
        return false;
      }

      const hasSelected = descendants.some(child => selectedKeys.includes(entryKey(child)));
      return hasSelected && !descendants.every(child => selectedKeys.includes(entryKey(child)));
    },
    [descendantsByFolder, selectedKeys]
  );

  const toggleEntry = useCallback(
    entry => {
      const key = entryKey(entry);

      setSelectedKeys(prev => {
        const keys = new Set(prev);
        const descendants = entry.is_dir ? descendantsByFolder.get(entry.name) || [] : [];
        const checked = entry.is_dir
          ? descendants.length === 0
            ? keys.has(key)
            : descendants.every(child => keys.has(entryKey(child)))
          : keys.has(key);

        const affected = [key, ...descendants.map(entryKey)];

        if (checked) {
          affected.forEach(item => keys.delete(item));
        } else {
          affected.forEach(item => keys.add(item));
        }

        let parentName = getParentName(entry.name);

        while (parentName) {
          const parentEntry = entriesByName.get(parentName);

          if (parentEntry && parentEntry.is_dir) {
            const parentDescendants = descendantsByFolder.get(parentName) || [];
            const parentKey = entryKey(parentEntry);

            if (
              parentDescendants.length > 0 &&
              parentDescendants.every(child => keys.has(entryKey(child)))
            ) {
              keys.add(parentKey);
            } else {
              keys.delete(parentKey);
            }
          }

          parentName = getParentName(parentName);
        }

        return Array.from(keys);
      });
    },
    [descendantsByFolder, entriesByName]
  );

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
    if (!isOwnStorage || uploadFiles.length === 0) {
      return;
    }

    setErrorMessage(null);
    setUploading(true);

    const totalFileCount = uploadFiles.length;
    const batches = splitUploadBatches(uploadFiles);
    let uploadedFileCount = 0;

    setUploadProgress({ uploaded: 0, total: totalFileCount });

    try {
      for (const batch of batches) {
        const result = await uploadStorageFiles({
          variables: {
            files: batch,
            paths: batch.map(getUploadPath)
          }
        });
        const payload = result.data?.upload_user_storage_files;

        if (!payload?.triumph) {
          throw new Error(payload?.message || getTranslation("Upload failed"));
        }

        uploadedFileCount += batch.length;
        setUploadProgress({ uploaded: uploadedFileCount, total: totalFileCount });
      }

      window.logger.suc(getTranslation("Upload successful"));
      setUploadFiles([]);
      setShowAllUploadFiles(false);

      await refetch();
    } catch (e) {
      if (uploadedFileCount > 0) {
        setUploadFiles(prev => prev.slice(uploadedFileCount));
      }

      try {
        await refetch();
      } catch (refetchError) {
        // Keep the upload error visible even if list refresh fails.
      }

      const message = getGraphQLErrorMessage(e) || getTranslation("Upload failed");
      setErrorMessage(message);
    } finally {
      setUploading(false);
      setUploadProgress(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      if (folderInputRef.current) {
        folderInputRef.current.value = "";
      }
    }
  }, [getTranslation, isOwnStorage, refetch, uploadFiles, uploadStorageFiles]);

  const downloadOne = useCallback(
    async (name, isDir = false) => {
      setDownloadingNames(prev => (prev.includes(name) ? prev : [...prev, name]));

      try {
        const downloadedFile = await downloadUserStorageFile(name, {
          fallbackErrorMessage: getTranslation("Download failed"),
          ownerLogin: targetOwnerLogin
        });
        const objectUrl = URL.createObjectURL(downloadedFile);
        const link = document.createElement("a");
        const baseName = getBaseName(name);

        link.href = objectUrl;
        link.download = isDir ? `${baseName}.zip` : baseName;
        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

        return true;
      } catch (e) {
        setErrorMessage(e?.message || getTranslation("Download failed"));
        return false;
      } finally {
        setDownloadingNames(prev => prev.filter(item => item !== name));
      }
    },
    [getTranslation, targetOwnerLogin]
  );

  const onDownloadSelected = useCallback(async () => {
    setErrorMessage(null);

    const topLevelSelected = selectedEntries.filter(entry => {
      let parentName = getParentName(entry.name);

      while (parentName) {
        const parentEntry = entriesByName.get(parentName);
        if (parentEntry && parentEntry.is_dir && selectedKeys.includes(entryKey(parentEntry))) {
          return false;
        }
        parentName = getParentName(parentName);
      }

      return true;
    });

    for (const entry of topLevelSelected) {
      await downloadOne(entry.name, Boolean(entry.is_dir));
    }
  }, [downloadOne, entriesByName, selectedEntries, selectedKeys]);

  const onCreatePublicLink = useCallback(
    async entry => {
      if (!entry || entry.is_dir || creatingLinkName) {
        return;
      }

      setErrorMessage(null);
      setCreatingLinkName(entry.name);

      try {
        const result = await createStoragePublicLink({
          variables: { name: entry.name, login: targetOwnerLogin }
        });
        const payload = result.data?.create_user_storage_public_link;

        if (!payload?.triumph || !payload?.link) {
          throw new Error(payload?.message || getTranslation("Failed to create public link"));
        }

        const url = buildUserStoragePublicLink(payload.link);
        setPublicLink({ name: entry.name, url });

        if (await copyTextToClipboard(url)) {
          window.logger.suc(getTranslation("Public link copied to clipboard"));
        }
      } catch (e) {
        setErrorMessage(getGraphQLErrorMessage(e) || getTranslation("Failed to create public link"));
      } finally {
        setCreatingLinkName(null);
      }
    },
    [createStoragePublicLink, creatingLinkName, getTranslation, targetOwnerLogin]
  );

  const onCopyPublicLink = useCallback(async () => {
    if (!publicLink) {
      return;
    }

    if (await copyTextToClipboard(publicLink.url)) {
      window.logger.suc(getTranslation("Public link copied to clipboard"));
    }
  }, [getTranslation, publicLink]);

  const openFileInBrowser = useCallback(
    entry => {
      if (!entry || entry.is_dir) {
        return;
      }

      setErrorMessage(null);
      const url = getUserStorageFileUrl(entry.name, {
        ownerLogin: targetOwnerLogin,
        inline: true
      });
      window.open(url, "_blank", "noopener,noreferrer");
    },
    [targetOwnerLogin]
  );

  const onFileMenuAction = useCallback(
    async (entry, action) => {
      setOpenFileMenuKey(null);

      if (action === "open") {
        openFileInBrowser(entry);
      } else if (action === "create-public-link") {
        await onCreatePublicLink(entry);
      } else if (action === "download") {
        setErrorMessage(null);
        await downloadOne(entry.name, false);
      }
    },
    [downloadOne, onCreatePublicLink, openFileInBrowser]
  );

  const startDelete = useCallback(() => {
    if (!isOwnStorage || selectedEntries.length === 0) {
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
  }, [countFilesForEntries, isOwnStorage, selectedEntries]);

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

  const storageOwnerDropdown = (
    <Dropdown
      selection
      search
      loading={ownersLoading}
      options={storageOwnerOptions}
      value={selectedOwnerLogin || user.login || ""}
      onChange={onStorageOwnerChange}
      style={{ minWidth: "16em" }}
    />
  );

  const alignOrangeWithOwnerSelector =
    isAdmin && !targetOwnerLogin && ownerSelectorWidth > 0;

  return (
    <Modal open className="lingvo-modal2" closeIcon onClose={close} size="large" dimmer="blurring">
      <Modal.Header>
        {targetOwnerLogin
          ? `${getTranslation("User storage")}: ${targetOwnerLogin} (${getTranslation("Read-only")})`
          : getTranslation("My storage")}
      </Modal.Header>
      <Modal.Content scrolling style={{ minHeight: "520px" }}>
        {errorMessage && (
          <Message negative onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Message>
        )}

        {publicLink && (
          <Message positive onDismiss={() => setPublicLink(null)}>
            <Message.Header>{`${getTranslation("Public link")}: ${publicLink.name}`}</Message.Header>
            <div style={{ marginTop: "0.5em", wordBreak: "break-all" }}>
              <a href={publicLink.url} target="_blank" rel="noopener noreferrer">
                {publicLink.url}
              </a>
            </div>
            <div
              style={{
                marginTop: "0.5em",
                display: "flex",
                alignItems: "center",
                gap: "0.75em",
                flexWrap: "wrap"
              }}
            >
              <Button
                type="button"
                basic
                size="mini"
                icon="copy"
                content={getTranslation("Copy link")}
                onClick={onCopyPublicLink}
              />
              <a
                href={getUserStorageDownloadLink(publicLink.url)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {getTranslation("Download")}
              </a>
            </div>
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

        {targetOwnerLogin ? (
          <div
            style={{
              marginBottom: "1em",
              display: "flex",
              alignItems: "center",
              gap: "1em",
              flexWrap: "nowrap"
            }}
          >
            <span style={{ whiteSpace: "nowrap" }}>
              {`${getTranslation("User")}:`}
            </span>
            {storageOwnerDropdown}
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
              style={{ marginLeft: "auto", whiteSpace: "nowrap" }}
            />
          </div>
        ) : (
          <div
            style={{
              marginBottom: "1em",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between"
            }}
          >
            <div
              style={{
                flex: "0 1 auto",
                maxWidth: "100%",
                minWidth: 0,
                marginRight: "0.5em",
                display: "flex",
                flexDirection: "column"
              }}
            >
              {isAdmin && !targetOwnerLogin && (
                <div
                  ref={ownerSelectorRef}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    alignSelf: "flex-start",
                    gap: "0.75em",
                    maxWidth: "100%",
                    marginBottom: "1em"
                  }}
                >
                  <span>{`${getTranslation("User")}:`}</span>
                  {storageOwnerDropdown}
                </div>
              )}
              <div
                style={{
                  flex: "0 1 auto",
                  width: alignOrangeWithOwnerSelector ? `${ownerSelectorWidth}px` : "fit-content",
                  maxWidth: "100%",
                  minWidth: 0,
                  boxSizing: "border-box",
                  padding: "0.75em 1.25em",
                  border: "1px solid rgba(255, 165, 0, 0.25)",
                  borderRadius: "8px",
                  backgroundColor: "rgba(255, 165, 0, 0.04)"
                }}
              >
              <div style={{ width: alignOrangeWithOwnerSelector ? "100%" : "320px", maxWidth: "100%" }}>
                {uploadFiles.length === 0 && (
                  <div style={{ marginBottom: "0.5em", color: "#999999" }}>
                    {isOwnStorage ? getTranslation("No file selected") : getTranslation("Read-only")}
                  </div>
                )}
                {uploadFiles.length > 0 && (
                  <div style={{ marginBottom: "0.5em" }}>
                    {visibleUploadFiles.map((file, index) => (
                      <div
                        key={`${getUploadPath(file)}-${index}`}
                        style={{ wordBreak: "break-word", overflowWrap: "anywhere" }}
                      >
                        {getUploadPath(file)}
                      </div>
                    ))}
                  </div>
                )}
                {uploadFiles.length > MAX_VISIBLE_UPLOAD_FILES && (
                  <Button
                    type="button"
                    basic
                    content={showAllUploadFiles ? getTranslation("See less...") : getTranslation("See more...")}
                    onClick={() => setShowAllUploadFiles(prev => !prev)}
                    style={{ width: "100%", marginBottom: "0.5em" }}
                  />
                )}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
                    gap: "0.5em",
                    alignItems: "stretch"
                  }}
                >
                  <Dropdown
                    disabled={!isOwnStorage || uploading || deleting}
                    icon={{
                      name: "dropdown",
                      style: {
                        color: "#767676",
                        position: "absolute",
                        right: "0.75em",
                        top: "50%",
                        margin: 0,
                        transform: "translateY(-50%)"
                      }
                    }}
                    trigger={
                      <Button
                        content={`${getTranslation("Browse")}...`}
                        disabled={!isOwnStorage || uploading || deleting}
                        style={{
                          display: "block",
                          width: "100%",
                          margin: 0,
                          backgroundColor: "#e0e1e2",
                          color: "#767676"
                        }}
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
                    style={{ minWidth: 0 }}
                  />
                  <Button
                    color="green"
                    content={getTranslation("Upload")}
                    disabled={!isOwnStorage || uploadFiles.length === 0 || uploading || deleting}
                    loading={uploading}
                    onClick={onUpload}
                    style={{ margin: 0 }}
                  />
                </div>
                {uploading && uploadProgress && (
                  <div
                    style={{
                      marginTop: "0.5em",
                      width: "100%",
                      fontSize: "0.9em",
                      color: "#767676",
                      textAlign: "center"
                    }}
                  >
                    {`${getTranslation("Uploading")}... ${uploadProgress.uploaded} / ${uploadProgress.total}`}
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  disabled={!isOwnStorage}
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
                  disabled={!isOwnStorage}
                  style={{ display: "none" }}
                  onChange={event => {
                    setUploadFiles(Array.from(event.target.files || []));
                    setShowAllUploadFiles(false);
                  }}
                />
              </div>
            </div>
            </div>
            <div
              ref={stacksAreaRef}
              aria-hidden="true"
              style={{
                flex: "1 1 auto",
                alignSelf: "stretch",
                minWidth: 0,
                margin: "0 0.75em",
                position: "relative",
                overflow: "hidden"
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-around"
                }}
              >
                {stackTiles.count > 0 &&
                  Array.from({ length: stackTiles.count }).map((_, index) => (
                    <img
                      key={index}
                      src={tableBackground}
                      alt=""
                      draggable={false}
                      style={{
                        flex: "0 0 auto",
                        width: `${stackTiles.itemHeight * BOOK_STACKS_TILE_ASPECT}px`,
                        height: `${stackTiles.itemHeight}px`,
                        display: "block",
                        userSelect: "none"
                      }}
                    />
                  ))}
              </div>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                flexShrink: 0,
                marginLeft: "0.5em"
              }}
            >
              <Button
                negative
                icon="trash"
                content={`${getTranslation("Delete selected")} (${selectedEntries.length})`}
                disabled={
                  !isOwnStorage ||
                  selectedEntries.length === 0 ||
                  uploading ||
                  deleting ||
                  downloadingNames.length > 0 ||
                  deleteTargets !== null
                }
                onClick={startDelete}
                style={{ marginBottom: "1em", whiteSpace: "nowrap" }}
              />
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
                style={{ whiteSpace: "nowrap" }}
              />
            </div>
          </div>
        )}

        {loading && <Loader active inline="centered" content={getTranslation("Loading")} />}
        {error && (
          <Message negative>{`${getTranslation("General error, please contact administrators")}.`}</Message>
        )}
        {!loading && !error && files.length === 0 && <Message info>{getTranslation("No files")}</Message>}
        {!loading && !error && files.length > 0 && (
          <Table celled compact>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedKeys.length > 0 && !allSelected}
                    onChange={toggleAll}
                    disabled={deleteTargets !== null || deleting}
                  />
                </Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Name")}</Table.HeaderCell>
                <Table.HeaderCell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                  {getTranslation("Size")}
                </Table.HeaderCell>
                <Table.HeaderCell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                  {getTranslation("Last modified at")}
                </Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {visibleEntries.map(({ entry, depth }) => (
                <Table.Row key={entryKey(entry)}>
                  <Table.Cell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                    <Checkbox
                      checked={isEntryChecked(entry)}
                      indeterminate={isEntryIndeterminate(entry)}
                      onChange={() => toggleEntry(entry)}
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
                      {entry.is_dir ? (
                        <span
                          style={{
                            fontWeight: "bold",
                            color: "blue"
                          }}
                          title={entry.name}
                        >
                          {getBaseName(entry.name)}
                        </span>
                      ) : (
                        <Dropdown
                          icon={null}
                          className="lingvo-dropdown-inline"
                          trigger={
                            <span
                              role="button"
                              tabIndex={0}
                              style={{
                                fontStyle: depth > 0 ? "italic" : undefined,
                                color: depth > 0 ? "green" : undefined,
                                cursor: creatingLinkName === entry.name ? "progress" : "pointer",
                                textDecoration: "underline",
                                opacity: creatingLinkName === entry.name ? 0.6 : undefined
                              }}
                              title={entry.name}
                            >
                              {getBaseName(entry.name)}
                            </span>
                          }
                          open={openFileMenuKey === entryKey(entry)}
                          onOpen={() => setOpenFileMenuKey(entryKey(entry))}
                          onClose={() => setOpenFileMenuKey(null)}
                          selectOnBlur={false}
                          pointing
                        >
                          <Dropdown.Menu>
                            <Dropdown.Item
                              value="open"
                              text={getTranslation("Open")}
                              onClick={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                onFileMenuAction(entry, "open");
                              }}
                            />
                            <Dropdown.Item
                              value="create-public-link"
                              text={getTranslation("Create public link")}
                              onClick={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                onFileMenuAction(entry, "create-public-link");
                              }}
                            />
                            <Dropdown.Item
                              value="download"
                              text={getTranslation("Download")}
                              onClick={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                onFileMenuAction(entry, "download");
                              }}
                            />
                          </Dropdown.Menu>
                        </Dropdown>
                      )}
                    </span>
                  </Table.Cell>
                  <Table.Cell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                    {formatSize(entry.size)}
                  </Table.Cell>
                  <Table.Cell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                    {formatStorageDate(entry.last_modified)}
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
