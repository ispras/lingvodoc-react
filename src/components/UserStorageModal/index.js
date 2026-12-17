import React, { useContext } from "react";
import { Loader, Message, Modal, Table } from "semantic-ui-react";
import { useQuery } from "@apollo/client";
import PropTypes from "prop-types";

import { queryUserStorage } from "backend";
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

const formatDate = value => (value ? new Date(value).toLocaleString() : "");

const UserStorageModal = ({ close }) => {
  const getTranslation = useContext(TranslationContext);
  const { data, error, loading } = useQuery(queryUserStorage, { fetchPolicy: "network-only" });
  const files = data?.user_storage || [];

  return (
    <Modal open className="lingvo-modal2" closeIcon onClose={close} size="large" dimmer="blurring">
      <Modal.Header>{getTranslation("My storage")}</Modal.Header>
      <Modal.Content scrolling>
        {loading && <Loader active inline="centered" content={getTranslation("Loading")} />}
        {error && (
          <Message negative>{`${getTranslation("General error, please contact administrators")}.`}</Message>
        )}
        {!loading && !error && files.length === 0 && <Message info>{getTranslation("No files")}</Message>}
        {!loading && !error && files.length > 0 && (
          <Table celled compact>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>{getTranslation("Name")}</Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Size")}</Table.HeaderCell>
                <Table.HeaderCell>{getTranslation("Last modified at")}</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {files.map(file => (
                <Table.Row key={file.name}>
                  <Table.Cell>{file.name}</Table.Cell>
                  <Table.Cell>{formatSize(file.size)}</Table.Cell>
                  <Table.Cell>{formatDate(file.last_modified)}</Table.Cell>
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
