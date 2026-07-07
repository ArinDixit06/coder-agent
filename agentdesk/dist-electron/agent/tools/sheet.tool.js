"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SHEET_TOOL_DEFINITION = void 0;
exports.handleGenerateSheet = handleGenerateSheet;
const exceljs_1 = __importDefault(require("exceljs"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
exports.SHEET_TOOL_DEFINITION = {
    type: 'function',
    function: {
        name: 'generate_sheet',
        description: 'Generate an Excel spreadsheet (.xlsx) from tabular data',
        parameters: {
            type: 'object',
            properties: {
                sheets: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            name: { type: 'string', description: 'Name of the sheet tab (e.g. Q3 Sales)' },
                            headers: {
                                type: 'array',
                                items: { type: 'string' },
                                description: 'Column header labels'
                            },
                            rows: {
                                type: 'array',
                                items: {
                                    type: 'array',
                                    items: { type: 'string', description: 'Cell value (can be a string label, number string e.g. "100.5", or formula e.g. "=SUM(A1:A5)")' }
                                },
                                description: 'Tabular rows of data'
                            },
                            hasFormulas: { type: 'boolean', description: 'Set true if rows contain formula strings (e.g. =SUM(A1:A5))' }
                        },
                        required: ['name', 'headers', 'rows']
                    }
                },
                outputFileName: { type: 'string', description: 'Target filename (e.g. monthly_budget.xlsx)' }
            },
            required: ['sheets', 'outputFileName']
        }
    }
};
async function handleGenerateSheet(args, outputDir) {
    const workbook = new exceljs_1.default.Workbook();
    workbook.creator = 'AgentDesk';
    workbook.lastModifiedBy = 'AgentDesk';
    for (const s of args.sheets) {
        const ws = workbook.addWorksheet(s.name, {
            views: [{ showGridLines: true }]
        });
        // Add Headers
        ws.columns = s.headers.map(h => ({
            header: h,
            key: h,
            width: Math.max(h.length + 5, 12)
        }));
        // Style Header Row
        const headerRow = ws.getRow(1);
        headerRow.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFE8536A' } // ARIN-OS pink accent for header
        };
        headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
        // Add Rows
        for (const rowData of s.rows) {
            // If there are formula strings, map them to formula objects
            const processedRow = rowData.map(val => {
                if (typeof val === 'string') {
                    if (val.startsWith('=')) {
                        return { formula: val.slice(1) };
                    }
                    // Convert numeric values back to numbers for Excel mathematical compatibility
                    const num = Number(val);
                    if (!isNaN(num) && val.trim() !== '') {
                        return num;
                    }
                }
                return val;
            });
            ws.addRow(processedRow);
        }
        // Auto-fit Columns based on content length
        ws.columns.forEach(col => {
            let maxLen = 0;
            col.values?.forEach(val => {
                let valStr = '';
                if (val && typeof val === 'object' && 'formula' in val) {
                    valStr = '=' + val.formula;
                }
                else if (val !== undefined && val !== null) {
                    valStr = String(val);
                }
                if (valStr.length > maxLen) {
                    maxLen = valStr.length;
                }
            });
            col.width = Math.min(Math.max(maxLen + 4, 12), 40); // Cap width between 12 and 40
        });
    }
    const cleanFileName = args.outputFileName.endsWith('.xlsx') ? args.outputFileName : `${args.outputFileName}.xlsx`;
    const targetPath = path.join(outputDir, cleanFileName);
    console.log(`[sheet.tool] [BUILDING] Resolving XLSX file: ${targetPath}`);
    // Ensure outputDir exists
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }
    try {
        await workbook.xlsx.writeFile(targetPath);
        console.log(`[sheet.tool] [SUCCESS] Excel workbook created successfully: ${targetPath}`);
        return targetPath;
    }
    catch (err) {
        console.error(`[sheet.tool] [ERROR] Writing Excel workbook failed:`, err.message);
        throw err;
    }
}
