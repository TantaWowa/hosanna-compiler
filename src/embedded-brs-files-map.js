// Auto-generated file - do not edit manually
/* global module */
let files = new Map();

function getEmbeddedBrsFiles() {

    return files;
}

function setEmbeddedBrsFiles(newFiles) {
    files = newFiles;
}

function getEmbeddedBrsFile(filePath) {
    return getEmbeddedBrsFiles().get(filePath) || '';
}

module.exports = {
    getEmbeddedBrsFile,
    setEmbeddedBrsFiles
};
