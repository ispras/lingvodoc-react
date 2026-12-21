import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Button, Checkbox, Dropdown, Input, Label, Loader, Message, Modal, Table } from "semantic-ui-react";
import { useLazyQuery, useMutation, useQuery } from "@apollo/client";
import PropTypes from "prop-types";

import {
  createUserStoragePublicLinkMutation,
  deleteUserStorageFilesMutation,
  moveUserStorageEntriesMutation,
  queryUserStorage,
  queryUserStorageOwners,
  queryUserStoragePublicLinks,
  renameUserStorageEntryMutation,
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
  getMediaKind,
  getStorageBaseName as getBaseName,
  getUserStorageDownloadLink,
  getUserStorageFileUrl,
  splitUploadBatches
} from "utils/userStorage";

import windowIcon from "../../images/book_stack_icon.svg";

import "./styles.scss";

const CONTENT_COLUMN_CELL_STYLE = { paddingLeft: "1.25em", paddingRight: "1.25em" };

const MAX_VISIBLE_UPLOAD_FILES = 5;

const entryKey = entry => `${entry.is_dir ? "dir" : "file"}:${entry.name}`;

const getParentName = name => {
  const index = name.lastIndexOf("/");
  return index === -1 ? null : name.slice(0, index);
};

const getCommonParentDirectory = entries => {
  if (!entries || entries.length === 0) {
    return "";
  }

  const splitParents = entries.map(entry => {
    const parent = getParentName(entry.name);
    return parent ? parent.split("/") : [];
  });

  let common = splitParents[0];

  for (let index = 1; index < splitParents.length; index += 1) {
    const parentParts = splitParents[index];
    let partIndex = 0;

    while (
      partIndex < common.length &&
      partIndex < parentParts.length &&
      common[partIndex] === parentParts[partIndex]
    ) {
      partIndex += 1;
    }

    common = common.slice(0, partIndex);
  }

  return common.join("/");
};

const getUploadPath = file => {
  const relativePath = file.webkitRelativePath;
  return relativePath && relativePath.length > 0 ? relativePath : file.name;
};

const isNameInEntries = (name, entries) =>
  entries.some(entry =>
    entry.is_dir ? name.startsWith(`${entry.name}/`) : name === entry.name
  );

const getAffectedPublicLinks = (links, entries) =>
  (links || []).filter(link => isNameInEntries(link.name, entries));

const SMALL_MODAL_PROPS = {
  className: "lingvo-modal2",
  closeIcon: true,
  size: "small",
  dimmer: "blurring"
};

const handleDialogKeyDown = (event, { submit, cancel, submitDisabled = false }) => {
  if (event.key === "Enter") {
    if (submitDisabled) {
      return;
    }
    event.preventDefault();
    submit();
  } else if (event.key === "Escape") {
    event.preventDefault();
    cancel();
  }
};

const renderPublicLinkRows = links =>
  links.map(link => (
    <div key={`${link.name}:${link.link}`} style={{ wordBreak: "break-all" }}>
      {link.name}:{" "}
      <a href={link.link} target="_blank" rel="noopener noreferrer">
        {link.link}
      </a>
    </div>
  ));

const getDropdownUpward = (anchorElement, menuHeight) => {
  if (!anchorElement) {
    return false;
  }

  const rect = anchorElement.getBoundingClientRect();
  const scrollContent = anchorElement.closest(".ui.modal > .content");
  const bottomLimit = scrollContent
    ? Math.min(window.innerHeight, scrollContent.getBoundingClientRect().bottom)
    : window.innerHeight;
  const spaceBelow = bottomLimit - rect.bottom;

  return spaceBelow < menuHeight;
};

const UserStorageModal = ({ close }) => {
  const getTranslation = useContext(TranslationContext);
  const user = useSelector(state => state.user.user) || {};
  const isAdmin = user.id === 1;

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const ownerSelectorRef = useRef(null);
  const moveLinksRequestRef = useRef(0);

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
  const [entryMenuUpward, setEntryMenuUpward] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [browseMenuOpen, setBrowseMenuOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState(null);
  const [mediaPreviewError, setMediaPreviewError] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState(null);
  const [renaming, setRenaming] = useState(false);
  const [moveTargets, setMoveTargets] = useState(null);
  const [moveDirectory, setMoveDirectory] = useState("");
  const [moveError, setMoveError] = useState(null);
  const [moving, setMoving] = useState(false);
  const [movePublicLinks, setMovePublicLinks] = useState([]);
  const [moveReassignLinks, setMoveReassignLinks] = useState(true);
  const [moveFilesOnly, setMoveFilesOnly] = useState(false);
  const [loadingMovePublicLinks, setLoadingMovePublicLinks] = useState(false);
  const [reassignedPublicLinks, setReassignedPublicLinks] = useState([]);

  const closeMediaPreview = useCallback(() => {
    setMediaPreview(null);
    setMediaPreviewError(null);
  }, []);

  const closeEntryMenu = useCallback(() => {
    setOpenFileMenuKey(null);
    setEntryMenuUpward(false);
  }, []);

  const resetRenameDialog = useCallback(() => {
    setRenameTarget(null);
    setRenameValue("");
    setRenameError(null);
  }, []);

  const resetMoveDialog = useCallback(() => {
    moveLinksRequestRef.current += 1;
    setMoveTargets(null);
    setMoveDirectory("");
    setMoveError(null);
    setMovePublicLinks([]);
    setMoveReassignLinks(true);
    setMoveFilesOnly(false);
    setLoadingMovePublicLinks(false);
  }, []);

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
  const [renameStorageEntry] = useMutation(renameUserStorageEntryMutation);
  const [moveStorageEntries] = useMutation(moveUserStorageEntriesMutation);
  const [loadMovePublicLinks] = useLazyQuery(queryUserStoragePublicLinks, {
    fetchPolicy: "network-only"
  });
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
    closeEntryMenu();
    setHeaderMenuOpen(false);
    setBrowseMenuOpen(false);
    closeMediaPreview();
    resetRenameDialog();
    setRenaming(false);
    resetMoveDialog();
    setMoving(false);
    setReassignedPublicLinks([]);
  }, [closeEntryMenu, closeMediaPreview, resetMoveDialog, resetRenameDialog]);

  const files = useMemo(
    () => (data?.user_storage || []).filter(file => getBaseName(file.name) !== ".empty"),
    [data]
  );

  const folderNames = useMemo(
    () => files.filter(entry => entry.is_dir).map(entry => entry.name),
    [files]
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

  const topLevelSelectedEntries = useMemo(
    () =>
      selectedEntries.filter(entry => {
        let parentName = getParentName(entry.name);

        while (parentName) {
          const parentEntry = entriesByName.get(parentName);
          if (parentEntry && parentEntry.is_dir && selectedKeys.includes(entryKey(parentEntry))) {
            return false;
          }
          parentName = getParentName(parentName);
        }

        return true;
      }),
    [entriesByName, selectedEntries, selectedKeys]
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

  const allFoldersExpanded =
    folderNames.length > 0 && folderNames.every(name => expandedFolders.includes(name));

  const toggleAllFolders = useCallback(() => {
    setExpandedFolders(allFoldersExpanded ? [] : folderNames);
  }, [allFoldersExpanded, folderNames]);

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

  const openFilePicker = useCallback(kind => {
    const input = kind === "files" ? fileInputRef.current : folderInputRef.current;

    if (!input) {
      return;
    }

    input.value = "";
    input.click();
  }, []);

  const onUploadFilesPicked = useCallback(event => {
    setUploadFiles(Array.from(event.target.files || []));
    setShowAllUploadFiles(false);
    event.target.value = "";
  }, []);

  const downloadOne = useCallback(
    async (name, isDir = false) => {
      setDownloadingNames(prev => (prev.includes(name) ? prev : [...prev, name]));

      try {
        const downloadedFile = await downloadUserStorageFile(name, {
          fallbackErrorMessage: getTranslation("Download failed"),
          ownerLogin: targetOwnerLogin,
          // Firefox opens PDFs (and other internally handled types) in a new tab
          // despite the download attribute when the type is octet-stream/pdf.
          // A non-renderable download MIME type forces saving the file.
          mimeType: "application/x-download"
        });
        const objectUrl = URL.createObjectURL(downloadedFile);
        const link = document.createElement("a");
        const baseName = getBaseName(name);

        link.href = objectUrl;
        link.download = isDir ? `${baseName}.zip` : baseName;
        document.body.appendChild(link);
        link.click();

        setTimeout(() => {
          link.remove();
          URL.revokeObjectURL(objectUrl);
        }, 10000);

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

    for (const entry of topLevelSelectedEntries) {
      await downloadOne(entry.name, Boolean(entry.is_dir));
    }
  }, [downloadOne, topLevelSelectedEntries]);

  const closeMoveDialog = useCallback(() => {
    if (moving) {
      return;
    }

    resetMoveDialog();
  }, [moving, resetMoveDialog]);

  const startMoveSelected = useCallback(() => {
    if (!isOwnStorage || topLevelSelectedEntries.length === 0) {
      return;
    }

    setErrorMessage(null);
    setMoveTargets(topLevelSelectedEntries);
    setMoveDirectory(getCommonParentDirectory(topLevelSelectedEntries));
    setMoveError(null);
    setMovePublicLinks([]);
    setMoveReassignLinks(true);
    setMoveFilesOnly(false);

    const requestId = ++moveLinksRequestRef.current;
    setLoadingMovePublicLinks(true);

    loadMovePublicLinks()
      .then(result => {
        if (requestId !== moveLinksRequestRef.current) {
          return;
        }

        const links = (result.data?.user_storage_public_links || []).map(link => ({
          ...link,
          link: buildUserStoragePublicLink(link.link)
        }));
        const affected = getAffectedPublicLinks(links, topLevelSelectedEntries);
        setMovePublicLinks(affected);
        setMoveReassignLinks(affected.length > 0);
      })
      .catch(() => {
        if (requestId !== moveLinksRequestRef.current) {
          return;
        }

        setMovePublicLinks([]);
        setMoveReassignLinks(false);
      })
      .finally(() => {
        if (requestId === moveLinksRequestRef.current) {
          setLoadingMovePublicLinks(false);
        }
      });
  }, [isOwnStorage, loadMovePublicLinks, topLevelSelectedEntries]);

  const moveEntries = useMemo(() => {
    if (!moveTargets) {
      return [];
    }

    if (!moveFilesOnly) {
      return moveTargets;
    }

    const entries = [];
    const seen = new Set();

    moveTargets.forEach(entry => {
      if (!entry.is_dir) {
        if (!seen.has(entry.name)) {
          seen.add(entry.name);
          entries.push(entry);
        }
        return;
      }

      const prefix = `${entry.name}/`;
      files.forEach(file => {
        if (!file.is_dir && file.name.startsWith(prefix) && !seen.has(file.name)) {
          seen.add(file.name);
          entries.push(file);
        }
      });
    });

    return entries.sort((first, second) => first.name.localeCompare(second.name));
  }, [files, moveFilesOnly, moveTargets]);

  const submitMove = useCallback(async () => {
    if (!moveTargets || moveEntries.length === 0 || moving) {
      return;
    }

    const targetDir = moveDirectory.trim().replace(/^\/+|\/+$/g, "");
    const names = moveEntries.filter(entry => !entry.is_dir).map(entry => entry.name);
    const directories = moveEntries.filter(entry => entry.is_dir).map(entry => entry.name);
    const reassignPublicLinks = Boolean(moveReassignLinks && movePublicLinks.length > 0);

    setMoving(true);
    setMoveError(null);

    try {
      const result = await moveStorageEntries({
        variables: { names, directories, targetDir, reassignPublicLinks }
      });
      const payload = result.data?.move_user_storage_entries;

      if (!payload?.triumph) {
        throw new Error(payload?.message || getTranslation("Move failed"));
      }

      window.logger.suc(getTranslation("Move successful"));

      const reassignedLinks = (payload.reassigned_links || []).map(link => ({
        ...link,
        link: buildUserStoragePublicLink(link.link)
      }));
      if (reassignedLinks.length > 0) {
        setReassignedPublicLinks(reassignedLinks);
      }

      if (reassignPublicLinks && publicLink) {
        const reassignedMatch = reassignedLinks.find(link => link.link === publicLink.url);
        if (reassignedMatch) {
          setPublicLink({ ...publicLink, name: reassignedMatch.name });
        }
      }

      if (!reassignPublicLinks && publicLink && isNameInEntries(publicLink.name, moveEntries)) {
        setPublicLink(null);
      }

      if (mediaPreview && isNameInEntries(mediaPreview.name, moveEntries)) {
        closeMediaPreview();
      }

      resetMoveDialog();

      await refetch();
    } catch (e) {
      setMoveError(getGraphQLErrorMessage(e) || getTranslation("Move failed"));
    } finally {
      setMoving(false);
    }
  }, [
    closeMediaPreview,
    getTranslation,
    mediaPreview,
    moveDirectory,
    moveEntries,
    movePublicLinks,
    moveReassignLinks,
    moveStorageEntries,
    moveTargets,
    moving,
    publicLink,
    refetch,
    resetMoveDialog
  ]);

  const onCreatePublicLink = useCallback(
    async entry => {
      if (!entry || entry.is_dir || creatingLinkName) {
        return;
      }

      if (publicLink && publicLink.name === entry.name) {
        if (await copyTextToClipboard(publicLink.url)) {
          window.logger.suc(getTranslation("Public link copied to clipboard"));
        }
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
    [createStoragePublicLink, creatingLinkName, getTranslation, publicLink, targetOwnerLogin]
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

      const mediaKind = getMediaKind(entry.name);

      if (mediaKind) {
        setMediaPreviewError(null);
        setMediaPreview({ name: entry.name, kind: mediaKind });
        return;
      }

      const url = getUserStorageFileUrl(entry.name, {
        ownerLogin: targetOwnerLogin,
        inline: true
      });
      window.open(url, "_blank", "noopener,noreferrer");
    },
    [targetOwnerLogin]
  );

  const openRenameDialog = useCallback(entry => {
    if (!entry) {
      return;
    }

    setRenameTarget(entry);
    setRenameValue(getBaseName(entry.name));
    setRenameError(null);
  }, []);

  const closeRenameDialog = useCallback(() => {
    if (renaming) {
      return;
    }

    resetRenameDialog();
  }, [renaming, resetRenameDialog]);

  const submitRename = useCallback(async () => {
    if (!renameTarget || renaming) {
      return;
    }

    const trimmedValue = renameValue.trim();

    if (!trimmedValue || trimmedValue === getBaseName(renameTarget.name)) {
      return;
    }

    const parentName = getParentName(renameTarget.name);
    const newName = parentName ? `${parentName}/${trimmedValue}` : trimmedValue;

    setRenaming(true);
    setRenameError(null);

    try {
      const result = await renameStorageEntry({
        variables: {
          name: renameTarget.name,
          newName,
          isDir: Boolean(renameTarget.is_dir)
        }
      });
      const payload = result.data?.rename_user_storage_entry;

      if (!payload?.triumph) {
        throw new Error(payload?.message || getTranslation("Rename failed"));
      }

      window.logger.suc(getTranslation("Rename successful"));

      if (publicLink) {
        if (renameTarget.is_dir && publicLink.name.startsWith(`${renameTarget.name}/`)) {
          setPublicLink({
            ...publicLink,
            name: `${newName}${publicLink.name.slice(renameTarget.name.length)}`
          });
        } else if (!renameTarget.is_dir && publicLink.name === renameTarget.name) {
          setPublicLink({ ...publicLink, name: newName });
        }
      }

      if (mediaPreview && mediaPreview.name === renameTarget.name) {
        closeMediaPreview();
      }

      resetRenameDialog();

      await refetch();
    } catch (e) {
      setRenameError(getGraphQLErrorMessage(e) || getTranslation("Rename failed"));
    } finally {
      setRenaming(false);
    }
  }, [
    closeMediaPreview,
    getTranslation,
    mediaPreview,
    publicLink,
    refetch,
    renameStorageEntry,
    renameTarget,
    renameValue,
    renaming,
    resetRenameDialog
  ]);

  const onFileMenuAction = useCallback(
    async (entry, action) => {
      setOpenFileMenuKey(null);

      if (action === "open") {
        openFileInBrowser(entry);
      } else if (action === "rename") {
        openRenameDialog(entry);
      } else if (action === "create-public-link") {
        await onCreatePublicLink(entry);
      }
    },
    [onCreatePublicLink, openFileInBrowser, openRenameDialog]
  );

  const onEntryMenuItemClick = useCallback(
    (event, entry, action) => {
      event.preventDefault();
      event.stopPropagation();
      closeEntryMenu();
      onFileMenuAction(entry, action);
    },
    [closeEntryMenu, onFileMenuAction]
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
    if (deleting) {
      return;
    }

    setDeleteTargets(null);
    setConfirmationText("");
  }, [deleting]);

  const expectedConfirmation = deleteTargets
    ? `${getTranslation("I agree to delete")} ${deleteTargets.fileCount} ${getTranslation(
        deleteTargets.fileCount === 1 ? "file" : "files"
      )}`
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

      window.logger.suc(getTranslation("Remove successful"));

      const deletedSet = new Set(deleteTargets.entryKeys);
      const isDeletedName = name =>
        deleteTargets.files.includes(name) ||
        deleteTargets.directories.some(
          directory => name === directory || name.startsWith(`${directory}/`)
        );

      if (publicLink && isDeletedName(publicLink.name)) {
        setPublicLink(null);
      }

      setReassignedPublicLinks(prev => prev.filter(link => !isDeletedName(link.name)));

      setSelectedKeys(prev => prev.filter(key => !deletedSet.has(key)));
      setDeleteTargets(null);
      setConfirmationText("");

      await refetch();
    } catch (e) {
      setErrorMessage(getGraphQLErrorMessage(e) || getTranslation("Remove failed"));
    } finally {
      setDeleting(false);
    }
  }, [
    confirmationText,
    deleteStorageFiles,
    deleteTargets,
    expectedConfirmation,
    getTranslation,
    publicLink,
    refetch
  ]);

  const onHeaderMenuItemClick = useCallback(
    (event, action) => {
      event.preventDefault();
      event.stopPropagation();
      setHeaderMenuOpen(false);

      if (action === "toggle-all") {
        toggleAll();
      } else if (action === "download-selected") {
        onDownloadSelected();
      } else if (action === "move-selected") {
        startMoveSelected();
      } else if (action === "remove-selected") {
        startDelete();
      }
    },
    [onDownloadSelected, startDelete, startMoveSelected, toggleAll]
  );

  const onMediaPreviewError = useCallback(() => {
    setMediaPreviewError(`${getTranslation("Cannot play this file in the browser")}.`);
  }, [getTranslation]);

  const getEntryMenuProps = entry => ({
    icon: null,
    className: "lingvo-dropdown-inline",
    open: openFileMenuKey === entryKey(entry),
    upward: openFileMenuKey === entryKey(entry) ? entryMenuUpward : false,
    onOpen: event => {
      const targetElement = event?.currentTarget || event?.target;
      const dropdownElement = targetElement?.closest?.(".dropdown");
      const itemCount = entry.is_dir
        ? 1
        : isOwnStorage
          ? 3
          : 2;
      // Item height (38px) + 3px gap + 18px menu padding + 4px menu margin.
      const menuHeight = itemCount * 41 + 19;
      setEntryMenuUpward(getDropdownUpward(dropdownElement, menuHeight));
      setOpenFileMenuKey(entryKey(entry));
    },
    onClose: closeEntryMenu,
    selectOnBlur: false,
    pointing: true
  });

  const selectionDisabled = deleteTargets !== null || deleting;
  const selectedActionsDisabled =
    selectedEntries.length === 0 ||
    uploading ||
    deleting ||
    downloadingNames.length > 0 ||
    deleteTargets !== null;

  const renderCancelButton = (disabled, onClick) => (
    <Button className="lingvo-button-basic-black" disabled={disabled} onClick={onClick}>
      {getTranslation("Cancel")}
    </Button>
  );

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

  const alignOrangeWithOwnerSelector = isAdmin && ownerSelectorWidth > 0;

  const filesFoldersSummary =
    !loading && !error
      ? `${getTranslation("Files")}: ${fileCount}, ${getTranslation("Folders")}: ${folderCount}`
      : null;

  const mediaPreviewUrl = mediaPreview
    ? getUserStorageFileUrl(mediaPreview.name, {
        ownerLogin: targetOwnerLogin,
        inline: true
      })
    : null;

  const hasStorageMessages = Boolean(
    errorMessage || publicLink || reassignedPublicLinks.length > 0
  );

  return (
    <>
    <Modal open className="lingvo-modal2" closeIcon onClose={close} size="large" dimmer="blurring">
      <Modal.Header>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5em" }}>
          <img
            src={windowIcon}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{ height: "1.4em", width: "auto", display: "block", userSelect: "none" }}
          />
          <span>
            {targetOwnerLogin
              ? `${getTranslation("User storage")}: ${targetOwnerLogin} (${getTranslation("Read-only")})`
              : getTranslation("My storage")}
          </span>
        </span>
      </Modal.Header>
      <Modal.Content scrolling style={{ minHeight: "520px" }}>
        {targetOwnerLogin ? (
          <>
            {filesFoldersSummary && (
              <div
                style={{
                  textAlign: "right",
                  fontStyle: "italic",
                  marginBottom: "0.75em",
                  marginRight: "0.75em"
                }}
              >
                {filesFoldersSummary}
              </div>
            )}
            <div
              style={{
                marginBottom: "1em",
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: "1em",
                flexWrap: "nowrap"
              }}
            >
              <span style={{ whiteSpace: "nowrap" }}>
                {`${getTranslation("User")}:`}
              </span>
              {storageOwnerDropdown}
            </div>
          </>
        ) : (
          <div
            style={{
              marginBottom: "1em",
              display: "flex",
              alignItems: "stretch",
              justifyContent: "space-between"
            }}
          >
            <div
              style={{
                maxWidth: "100%",
                minWidth: 0,
                display: "flex",
                flexDirection: "column"
              }}
            >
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
                    {getTranslation("No file selected")}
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
                    content={
                      showAllUploadFiles
                        ? getTranslation("See less...")
                        : `${getTranslation("See all ")} ${uploadFiles.length}...`
                    }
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
                    icon={null}
                    trigger={
                      <Button
                        content={`${getTranslation("Browse")}...`}
                        disabled={uploading || deleting}
                        style={{
                          display: "block",
                          width: "100%",
                          margin: 0,
                          backgroundColor: "#e0e1e2",
                          color: "#767676"
                        }}
                      />
                    }
                    disabled={uploading || deleting}
                    open={browseMenuOpen}
                    onOpen={() => setBrowseMenuOpen(true)}
                    onClose={() => setBrowseMenuOpen(false)}
                    selectOnBlur={false}
                    pointing
                    style={{ minWidth: 0 }}
                  >
                    <Dropdown.Menu>
                      <Dropdown.Item
                        value="files"
                        text={getTranslation("Browse files")}
                        onClick={event => {
                          event.preventDefault();
                          event.stopPropagation();
                          setBrowseMenuOpen(false);
                          openFilePicker("files");
                        }}
                      />
                      <Dropdown.Item
                        value="folder"
                        text={getTranslation("Browse folder")}
                        onClick={event => {
                          event.preventDefault();
                          event.stopPropagation();
                          setBrowseMenuOpen(false);
                          openFilePicker("folder");
                        }}
                      />
                    </Dropdown.Menu>
                  </Dropdown>
                  <Button
                    color="green"
                    content={
                      uploading && uploadProgress
                        ? `${getTranslation("Uploading")} ${Math.round(
                            (uploadProgress.uploaded / uploadProgress.total) * 100
                          )} %`
                        : getTranslation("Upload")
                    }
                    disabled={uploadFiles.length === 0 || uploading || deleting}
                    onClick={onUpload}
                    style={{ margin: 0, whiteSpace: "nowrap" }}
                  />
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  style={{ display: "none" }}
                  onChange={onUploadFilesPicked}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  webkitdirectory=""
                  style={{ display: "none" }}
                  onChange={onUploadFilesPicked}
                />
              </div>
            </div>
            </div>
            {(isAdmin || filesFoldersSummary) && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-end",
                  justifyContent: "flex-end",
                  marginLeft: "0.5em",
                  flexShrink: 0,
                  maxWidth: "100%"
                }}
              >
                {filesFoldersSummary && (
                  <div
                    style={{
                      textAlign: "right",
                      fontStyle: "italic",
                      marginBottom: isAdmin ? "0.75em" : 0,
                      marginRight: "0.75em",
                      whiteSpace: "nowrap"
                    }}
                  >
                    {filesFoldersSummary}
                  </div>
                )}
                {isAdmin && (
                  <div
                    ref={ownerSelectorRef}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.75em",
                      maxWidth: "100%"
                    }}
                  >
                    <span>{`${getTranslation("User")}:`}</span>
                    {storageOwnerDropdown}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {loading && <Loader active inline="centered" content={getTranslation("Loading")} />}
        {error && (
          <Message negative>{`${getTranslation("General error, please contact administrators")}.`}</Message>
        )}
        {!loading && !error && files.length === 0 && <Message info>{getTranslation("No files")}</Message>}
        {!loading && !error && files.length > 0 && (
          <Table celled compact className="user-storage-table">
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell collapsing style={CONTENT_COLUMN_CELL_STYLE}>
                  <Dropdown
                    icon={null}
                    className="lingvo-dropdown-inline"
                    trigger={
                      <Button
                        type="button"
                        size="small"
                        icon="bars"
                        className="user-storage-actions-button"
                        title={getTranslation("Actions")}
                        aria-label={getTranslation("Actions")}
                      />
                    }
                    open={headerMenuOpen}
                    onOpen={() => setHeaderMenuOpen(true)}
                    onClose={() => setHeaderMenuOpen(false)}
                    selectOnBlur={false}
                    pointing
                  >
                    <Dropdown.Menu>
                      <Dropdown.Item
                        value="toggle-all"
                        text={getTranslation("Select/deselect all")}
                        disabled={selectionDisabled}
                        onClick={event => onHeaderMenuItemClick(event, "toggle-all")}
                      />
                      <Dropdown.Item
                        value="download-selected"
                        text={`${getTranslation("Download selected")} (${selectedEntries.length})`}
                        disabled={selectedActionsDisabled}
                        onClick={event => onHeaderMenuItemClick(event, "download-selected")}
                      />
                      <Dropdown.Item
                        value="move-selected"
                        text={`${getTranslation("Move selected")} (${selectedEntries.length})`}
                        disabled={!isOwnStorage || selectedActionsDisabled || moving}
                        onClick={event => onHeaderMenuItemClick(event, "move-selected")}
                      />
                      <Dropdown.Item
                        value="remove-selected"
                        text={`${getTranslation("Remove selected")} (${selectedEntries.length})`}
                        disabled={!isOwnStorage || selectedActionsDisabled}
                        onClick={event => onHeaderMenuItemClick(event, "remove-selected")}
                      />
                    </Dropdown.Menu>
                  </Dropdown>
                </Table.HeaderCell>
                <Table.HeaderCell>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5em" }}>
                    <Button
                      type="button"
                      size="mini"
                      icon={allFoldersExpanded ? "folder open" : "folder"}
                      className="user-storage-folder-toggle-button"
                      disabled={folderNames.length === 0}
                      onClick={toggleAllFolders}
                      title={getTranslation(allFoldersExpanded ? "Collapse all" : "Expand all")}
                      aria-label={getTranslation(allFoldersExpanded ? "Collapse all" : "Expand all")}
                      style={{ margin: 0 }}
                    />
                    <span>{getTranslation("Name")}</span>
                  </span>
                </Table.HeaderCell>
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
                  <Table.Cell
                    collapsing
                    style={{
                      ...CONTENT_COLUMN_CELL_STYLE,
                      verticalAlign: "middle"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Checkbox
                        checked={isEntryChecked(entry)}
                        indeterminate={isEntryIndeterminate(entry)}
                        onChange={() => toggleEntry(entry)}
                        disabled={selectionDisabled}
                        style={{ margin: 0 }}
                      />
                    </div>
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
                        isOwnStorage ? (
                          <Dropdown
                            {...getEntryMenuProps(entry)}
                            trigger={
                              <span
                                role="button"
                                tabIndex={0}
                                style={{
                                  fontWeight: "bold",
                                  color: "blue",
                                  cursor: "pointer"
                                }}
                                title={entry.name}
                              >
                                {getBaseName(entry.name)}
                              </span>
                            }
                          >
                            <Dropdown.Menu>
                              <Dropdown.Item
                                value="rename"
                                text={getTranslation("Rename")}
                                onClick={event => onEntryMenuItemClick(event, entry, "rename")}
                              />
                            </Dropdown.Menu>
                          </Dropdown>
                        ) : (
                          <span
                            style={{
                              fontWeight: "bold",
                              color: "blue"
                            }}
                            title={entry.name}
                          >
                            {getBaseName(entry.name)}
                          </span>
                        )
                      ) : (
                        <Dropdown
                          {...getEntryMenuProps(entry)}
                          trigger={
                            <span
                              role="button"
                              tabIndex={0}
                              style={{
                                fontStyle: depth > 0 ? "italic" : undefined,
                                color: depth > 0 ? "green" : undefined,
                                cursor: creatingLinkName === entry.name ? "progress" : "pointer",
                                opacity: creatingLinkName === entry.name ? 0.6 : undefined
                              }}
                              title={entry.name}
                            >
                              {getBaseName(entry.name)}
                            </span>
                          }
                        >
                          <Dropdown.Menu>
                            <Dropdown.Item
                              value="open"
                              text={getTranslation("Open")}
                              onClick={event => onEntryMenuItemClick(event, entry, "open")}
                            />
                            {isOwnStorage && (
                              <Dropdown.Item
                                value="rename"
                                text={getTranslation("Rename")}
                                onClick={event => onEntryMenuItemClick(event, entry, "rename")}
                              />
                            )}
                            <Dropdown.Item
                              value="create-public-link"
                              text={getTranslation("Get public link")}
                              onClick={event =>
                                onEntryMenuItemClick(event, entry, "create-public-link")
                              }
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
      </Modal.Content>
      {hasStorageMessages && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 10,
            display: "flex",
            flexDirection: "column",
            gap: "0.5em",
            pointerEvents: "none"
          }}
        >
          {errorMessage && (
            <Message
              negative
              onDismiss={() => setErrorMessage(null)}
              style={{ margin: 0, pointerEvents: "auto" }}
            >
              {errorMessage}
            </Message>
          )}

          {publicLink && (
            <Message
              positive
              onDismiss={() => setPublicLink(null)}
              style={{ margin: 0, pointerEvents: "auto" }}
            >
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

          {reassignedPublicLinks.length > 0 && (
            <Message
              positive
              onDismiss={() => setReassignedPublicLinks([])}
              style={{ margin: 0, pointerEvents: "auto" }}
            >
              <Message.Header>{getTranslation("Public links reassigned")}</Message.Header>
              <div style={{ marginTop: "0.5em" }}>{renderPublicLinkRows(reassignedPublicLinks)}</div>
            </Message>
          )}
        </div>
      )}
    </Modal>
    {mediaPreview && (
      <Modal
        open
        className="lingvo-modal2"
        closeIcon
        onClose={closeMediaPreview}
        size="large"
        dimmer="blurring"
      >
        <Modal.Header>{getBaseName(mediaPreview.name)}</Modal.Header>
        <Modal.Content>
          {mediaPreviewError ? (
            <Message negative>{mediaPreviewError}</Message>
          ) : mediaPreview.kind === "audio" ? (
            <audio
              controls
              autoPlay
              src={mediaPreviewUrl}
              style={{ width: "100%" }}
              onError={onMediaPreviewError}
            />
          ) : (
            <video
              controls
              autoPlay
              playsInline
              src={mediaPreviewUrl}
              style={{ width: "100%", maxHeight: "70vh" }}
              onError={onMediaPreviewError}
            />
          )}
        </Modal.Content>
        <Modal.Actions>
          <Button
            className="lingvo-button-violet"
            icon="download"
            content={getTranslation("Download")}
            onClick={() => downloadOne(mediaPreview.name, false)}
          />
          <Button className="lingvo-button-basic-black" onClick={closeMediaPreview}>
            {getTranslation("Close")}
          </Button>
        </Modal.Actions>
      </Modal>
    )}
    {renameTarget && (
      <Modal open {...SMALL_MODAL_PROPS} onClose={closeRenameDialog}>
        <Modal.Header>{getTranslation("Rename")}</Modal.Header>
        <Modal.Content>
          <div style={{ marginBottom: "0.75em", color: "#767676", wordBreak: "break-all" }}>
            {renameTarget.name}
          </div>
          {renameError && (
            <Message negative onDismiss={() => setRenameError(null)}>
              {renameError}
            </Message>
          )}
          <Input
            fluid
            autoFocus
            value={renameValue}
            disabled={renaming}
            placeholder={getTranslation("Name")}
            onChange={event => setRenameValue(event.target.value)}
            onKeyDown={event =>
              handleDialogKeyDown(event, {
                submit: submitRename,
                cancel: closeRenameDialog
              })
            }
          />
        </Modal.Content>
        <Modal.Actions>
          <Button
            className="lingvo-button-greenest"
            loading={renaming}
            disabled={
              renaming ||
              !renameValue.trim() ||
              renameValue.trim() === getBaseName(renameTarget.name)
            }
            onClick={submitRename}
          >
            {getTranslation("Save")}
          </Button>
          {renderCancelButton(renaming, closeRenameDialog)}
        </Modal.Actions>
      </Modal>
    )}
    {moveTargets && (
      <Modal open {...SMALL_MODAL_PROPS} onClose={closeMoveDialog}>
        <Modal.Header>{getTranslation("Move selected")}</Modal.Header>
        <Modal.Content>
          {moveEntries.length > 0 ? (
            <ul
              style={{
                margin: "0 0 0.75em",
                paddingLeft: "1.25em",
                maxHeight: "180px",
                overflowY: "auto"
              }}
            >
              {moveEntries.map(entry => (
                <li key={entryKey(entry)} style={{ wordBreak: "break-all" }}>
                  {entry.name}
                </li>
              ))}
            </ul>
          ) : (
            <Message info>{getTranslation("No files")}</Message>
          )}
          <div style={{ marginBottom: "0.75em" }}>
            <Checkbox
              toggle
              checked={moveFilesOnly}
              disabled={moving}
              label={getTranslation("Files only")}
              onChange={(_event, checkboxData) => setMoveFilesOnly(Boolean(checkboxData.checked))}
            />
          </div>
          {loadingMovePublicLinks && (
            <Loader active inline="centered" size="small" content={getTranslation("Loading")} />
          )}
          {!loadingMovePublicLinks && movePublicLinks.length > 0 && (
            <Message warning>
              <Message.Header>{`${getTranslation("Public links")}:`}</Message.Header>
              <div style={{ marginTop: "0.5em" }}>{renderPublicLinkRows(movePublicLinks)}</div>
              <div style={{ marginTop: "0.75em" }}>
                <Checkbox
                  toggle
                  checked={moveReassignLinks}
                  disabled={moving}
                  label={getTranslation("Reassign public links to the new location")}
                  onChange={(_event, checkboxData) =>
                    setMoveReassignLinks(Boolean(checkboxData.checked))
                  }
                />
              </div>
            </Message>
          )}
          {moveError && (
            <Message negative onDismiss={() => setMoveError(null)}>
              {moveError}
            </Message>
          )}
          <div style={{ marginBottom: "0.5em" }}>
            {`${getTranslation("Destination folder")}:`}
          </div>
          <Input
            fluid
            autoFocus
            value={moveDirectory}
            disabled={moving}
            placeholder={getTranslation("Destination folder")}
            onChange={event => setMoveDirectory(event.target.value)}
            onKeyDown={event =>
              handleDialogKeyDown(event, {
                submit: submitMove,
                cancel: closeMoveDialog
              })
            }
          />
        </Modal.Content>
        <Modal.Actions>
          <Button
            className="lingvo-button-greenest"
            loading={moving}
            disabled={moving || loadingMovePublicLinks || moveEntries.length === 0}
            onClick={submitMove}
          >
            {getTranslation("Move")}
          </Button>
          {renderCancelButton(moving, closeMoveDialog)}
        </Modal.Actions>
      </Modal>
    )}
    {deleteTargets && (
      <Modal open {...SMALL_MODAL_PROPS} onClose={cancelDelete}>
        <Modal.Header>{getTranslation("Remove selected")}</Modal.Header>
        <Modal.Content>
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
            onKeyDown={event =>
              handleDialogKeyDown(event, {
                submit: confirmDelete,
                cancel: cancelDelete,
                submitDisabled: confirmationText !== expectedConfirmation || deleting
              })
            }
            style={{ marginBottom: "0.75em" }}
            disabled={deleting}
          />
        </Modal.Content>
        <Modal.Actions>
          <Button
            negative
            content={getTranslation("Delete")}
            disabled={confirmationText !== expectedConfirmation || deleting}
            loading={deleting}
            onClick={confirmDelete}
          />
          {renderCancelButton(deleting, cancelDelete)}
        </Modal.Actions>
      </Modal>
    )}
    </>
  );
};

UserStorageModal.propTypes = {
  close: PropTypes.func.isRequired
};

export default UserStorageModal;
