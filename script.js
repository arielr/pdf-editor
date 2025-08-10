const { PDFDocument, rgb, StandardFonts } = PDFLib;

const fileInput = document.getElementById('file-input');
const downloadBtn = document.getElementById('download-btn');
const pdfViewer = document.getElementById('pdf-viewer');
const fontFamilySelect = document.getElementById('font-family-select');
const fontSizeInput = document.getElementById('font-size-input');
const fontColorInput = document.getElementById('font-color-input');

let pdfJsDoc = null;
let pdfBytes = null;
let modifiedPdfBytes = null;
let textEdits = [];
let selectedItem = null;
let isDragging = false;
let isResizing = false;
let offsetX, offsetY;

// Set the workerSrc for pdf.js
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.10.377/pdf.worker.min.js';

fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) {
        return;
    }

    pdfBytes = await file.arrayBuffer();
    pdfJsDoc = await pdfjsLib.getDocument({ data: pdfBytes }).promise;
    renderPdf(pdfJsDoc);
});

async function renderPdf(pdf) {
    pdfViewer.innerHTML = ''; // Clear previous content
    const { PDFDocument } = PDFLib;
    const pdfDocForModification = await PDFDocument.load(pdfBytes);


    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1.5 });

        const pageContainer = document.createElement('div');
        pageContainer.className = 'page-container';
        pageContainer.setAttribute('data-page-number', i);
        pageContainer.style.width = `${viewport.width}px`;
        pageContainer.style.height = `${viewport.height}px`;

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        const renderContext = {
            canvasContext: context,
            viewport: viewport,
        };
        await page.render(renderContext).promise;
        pageContainer.appendChild(canvas);

        const textContent = await page.getTextContent();
        const textLayer = document.createElement('div');
        textLayer.className = 'text-layer';
        pageContainer.appendChild(textLayer);

        textContent.items.forEach((item, index) => {
            const textDiv = document.createElement('div');
            textDiv.className = 'text-item';
            textDiv.textContent = item.str;
            textDiv.setAttribute('data-item-index', index);
            textDiv.setAttribute('data-original-transform', JSON.stringify(item.transform));
            textDiv.setAttribute('data-original-width', item.width);
            textDiv.setAttribute('data-original-height', item.height);
            textDiv.setAttribute('data-original-font', item.fontName);

            const viewport = page.getViewport({ scale: 1.5 });
            const transform = pdfjsLib.Util.transform(viewport.transform, item.transform);

            textDiv.style.left = `${transform[4]}px`;
            textDiv.style.top = `${transform[5]}px`;
            textDiv.style.fontFamily = item.fontName;
            textDiv.style.height = `${item.height}px`;
            textDiv.style.width = `${item.width}px`
            textDiv.style.fontSize = `${item.height-1}px`;
            textDiv.style.transform = `scaleX(${item.transform[0]})`;

            textDiv.addEventListener('dblclick', () => {
                textDiv.contentEditable = true;
                textDiv.focus();
            });

            textDiv.addEventListener('blur', () => {
                textDiv.contentEditable = false;
                const newText = textDiv.textContent;
                const existingEdit = textEdits.find(edit => edit.itemIndex === index && edit.pageIndex === i - 1);
                if (existingEdit) {
                    existingEdit.newText = newText;
                } else if (newText !== item.str) {
                    textEdits.push({
                        pageIndex: i - 1,
                        itemIndex: index,
                        newText: newText,
                        originalText: item.str,
                        transform: item.transform,
                        width: item.width,
                        height: item.height,
                        fontName: item.fontName
                    });
                }
            });

            textDiv.addEventListener('mousedown', (e) => {
                if (textDiv.contentEditable === 'true') return;
                e.preventDefault();

                // Deselect previous item and remove its resizers
                if (selectedItem && selectedItem !== textDiv) {
                    selectedItem.classList.remove('selected');
                    document.querySelectorAll('.resizer').forEach(resizer => resizer.remove());
                }

                selectedItem = textDiv;
                isDragging = true;
                const rect = textDiv.getBoundingClientRect();
                const parentRect = pdfViewer.getBoundingClientRect();
                offsetX = e.clientX - rect.left + parentRect.left;
                offsetY = e.clientY - rect.top + parentRect.top;

                document.querySelectorAll('.text-item').forEach(el => el.classList.remove('selected'));
                textDiv.classList.add('selected');
                addResizer(textDiv);
                updateToolbar(textDiv);
            });

            textLayer.appendChild(textDiv);
        });

        pdfViewer.appendChild(pageContainer);
    }

    pdfViewer.addEventListener('mousemove', (e) => {
        if (!selectedItem) return;
        e.preventDefault();
        const parentRect = pdfViewer.getBoundingClientRect();

        if (isDragging) {
            let x = e.clientX - parentRect.left - offsetX;
            let y = e.clientY - parentRect.top - offsetY;
            selectedItem.style.left = `${x}px`;
            selectedItem.style.top = `${y}px`;
        } else if (isResizing) {
            const rect = selectedItem.getBoundingClientRect();
            let newWidth = e.clientX - rect.left;
            let newHeight = e.clientY - rect.top;
            selectedItem.style.width = `${newWidth}px`;
            selectedItem.style.height = `${newHeight}px`;
            selectedItem.style.fontSize = `${newHeight - 1}px`;
        }
    });

    pdfViewer.addEventListener('mouseup', (e) => {
        if (!selectedItem) return;
        e.preventDefault();

        const itemIndex = parseInt(selectedItem.getAttribute('data-item-index'));
        const pageContainer = selectedItem.closest('.page-container');
        if (!pageContainer) return;

        const pageNumber = parseInt(pageContainer.getAttribute('data-page-number'));
        const pageIndex = pageNumber - 1;
        let existingEdit = textEdits.find(edit => edit.itemIndex === itemIndex && edit.pageIndex === pageIndex);

        const createNewEdit = () => {
            const originalTransform = JSON.parse(selectedItem.getAttribute('data-original-transform'));
            const originalWidth = parseFloat(selectedItem.getAttribute('data-original-width'));
            const originalHeight = parseFloat(selectedItem.getAttribute('data-original-height'));
            const originalFont = selectedItem.getAttribute('data-original-font');

            return {
                pageIndex: pageIndex,
                itemIndex: itemIndex,
                newText: selectedItem.textContent,
                originalText: selectedItem.textContent, // This will be updated on blur
                transform: originalTransform,
                width: originalWidth,
                height: originalHeight,
                fontName: originalFont,
            };
        };

        if (!existingEdit) {
            existingEdit = createNewEdit();
            textEdits.push(existingEdit);
        }

        if (isDragging) {
            existingEdit.transform[4] = parseFloat(selectedItem.style.left);
            existingEdit.transform[5] = parseFloat(selectedItem.style.top);
        } else if (isResizing) {
            existingEdit.width = parseFloat(selectedItem.style.width);
            existingEdit.height = parseFloat(selectedItem.style.height);
        }

        isDragging = false;
        isResizing = false;
    });

    pdfViewer.addEventListener('mouseleave', () => {
        if (isDragging || isResizing) {
            isDragging = false;
            isResizing = false;
            // Don't deselect here, mouseup should handle it.
        }
    });
}

function addResizer(element) {
    // Remove existing resizers to prevent duplicates
    element.querySelectorAll('.resizer').forEach(resizer => resizer.remove());

    const resizer = document.createElement('div');
    resizer.className = 'resizer bottom-right';
    element.appendChild(resizer);

    resizer.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        isResizing = true;
        isDragging = false;
    });
}

document.addEventListener('click', (e) => {
    if (selectedItem && !selectedItem.contains(e.target) && !e.target.classList.contains('resizer') && !e.target.closest('#toolbar')) {
        selectedItem.classList.remove('selected');
        document.querySelectorAll('.resizer').forEach(resizer => resizer.remove());
        selectedItem = null;
    }
});

function updateToolbar(element) {
    fontFamilySelect.value = element.style.fontFamily || 'Helvetica';
    fontSizeInput.value = parseFloat(element.style.fontSize);
    fontColorInput.value = rgbToHex(element.style.color) || '#000000';
}

function handleStyleChange(property, value) {
    if (!selectedItem) return;
    selectedItem.style[property] = value;

    const itemIndex = parseInt(selectedItem.getAttribute('data-item-index'));
    const pageContainer = selectedItem.closest('.page-container');
    if (!pageContainer) return;
    const pageNumber = parseInt(pageContainer.getAttribute('data-page-number'));
    const pageIndex = pageNumber - 1;

    let existingEdit = textEdits.find(edit => edit.itemIndex === itemIndex && edit.pageIndex === pageIndex);
    if (!existingEdit) {
        // This part needs to be robust, let's just create a new edit if it doesn't exist
        const originalTransform = JSON.parse(selectedItem.getAttribute('data-original-transform'));
        existingEdit = {
            pageIndex: pageIndex,
            itemIndex: itemIndex,
            newText: selectedItem.textContent,
            transform: originalTransform,
            width: parseFloat(selectedItem.style.width),
            height: parseFloat(selectedItem.style.height),
            fontName: selectedItem.style.fontFamily,
            color: selectedItem.style.color,
        };
        textEdits.push(existingEdit);
    }

    if (property === 'fontFamily') existingEdit.fontName = value;
    if (property === 'fontSize') existingEdit.height = parseFloat(value); // Approximate height from font size
    if (property === 'color') existingEdit.color = hexToRgb(value);
}

fontFamilySelect.addEventListener('change', (e) => handleStyleChange('fontFamily', e.target.value));
fontSizeInput.addEventListener('change', (e) => {
    handleStyleChange('fontSize', `${e.target.value}px`);
});
fontColorInput.addEventListener('change', (e) => handleStyleChange('color', e.target.value));

function rgbToHex(rgb) {
    if (!rgb || !rgb.includes('rgb')) return '#000000';
    let [r, g, b] = rgb.match(/\d+/g).map(Number);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function hexToRgb(hex) {
    let r = 0, g = 0, b = 0;
    if (hex.length == 4) {
        r = "0x" + hex[1] + hex[1];
        g = "0x" + hex[2] + hex[2];
        b = "0x" + hex[3] + hex[3];
    } else if (hex.length == 7) {
        r = "0x" + hex[1] + hex[2];
        g = "0x" + hex[3] + hex[4];
        b = "0x" + hex[5] + hex[6];
    }
    return { r: +r / 255, g: +g / 255, b: +b / 255 };
}


downloadBtn.addEventListener('click', async () => {
    if (!pdfBytes) {
        alert('Please load a PDF first.');
        return;
    }

    if (textEdits.length === 0) {
        alert('No changes to save.');
        return;
    }

    modifiedPdfBytes = await applyChangesToPdf();

    const blob = new Blob([modifiedPdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modified.pdf';
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    document.body.removeChild(a);
});

async function applyChangesToPdf() {
    const { PDFDocument, rgb, StandardFonts } = PDFLib;
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();

    const fontCache = {};
    const getFont = async (fontName) => {
        if (fontCache[fontName]) return fontCache[fontName];
        let font;
        switch (fontName) {
            case 'Times-Roman':
                font = await pdfDoc.embedFont(StandardFonts.TimesRoman);
                break;
            case 'Courier':
                font = await pdfDoc.embedFont(StandardFonts.Courier);
                break;
            default:
                font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        }
        fontCache[fontName] = font;
        return font;
    };

    for (const edit of textEdits) {
        const page = pages[edit.pageIndex];
        const { width, height } = page.getSize();

        const pdfjsPage = await pdfJsDoc.getPage(edit.pageIndex + 1);
        const unscaledViewport = pdfjsPage.getViewport({ scale: 1 });

        // Erase old text
        const itemEl = document.querySelector(`.page-container[data-page-number='${edit.pageIndex + 1}'] .text-item[data-item-index='${edit.itemIndex}']`);
        const originalTransform = JSON.parse(itemEl.getAttribute('data-original-transform'));
        const originalWidth = parseFloat(itemEl.getAttribute('data-original-width'));
        const originalHeight = parseFloat(itemEl.getAttribute('data-original-height'));

        const clientRect = {
            x: originalTransform[4] / 1.5,
            y: (unscaledViewport.height - originalTransform[5] / 1.5) - originalHeight / 1.5,
            width: originalWidth / 1.5,
            height: originalHeight / 1.5
        };

        page.drawRectangle({
            x: clientRect.x,
            y: clientRect.y,
            width: clientRect.width + 2, // a bit wider to cover edges
            height: clientRect.height + 2,
            color: rgb(1, 1, 1),
        });

        // Draw new text
        const font = await getFont(edit.fontName);
        const newX = edit.transform[4] / 1.5;
        const newY = (unscaledViewport.height - edit.transform[5] / 1.5) - edit.height / 1.5;

        page.drawText(edit.newText, {
            x: newX,
            y: newY,
            font: font,
            size: edit.height / 1.5, // approximate size
            color: edit.color || rgb(0, 0, 0),
        });
    }

    return await pdfDoc.save();
}
