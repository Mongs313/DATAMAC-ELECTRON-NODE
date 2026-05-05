const { contextBridge, ipcRenderer } = require('electron');

function createListener(channel, callback) {
    ipcRenderer.removeAllListeners(channel);
    ipcRenderer.on(channel, callback);
    return () => ipcRenderer.removeListener(channel, callback);
}

contextBridge.exposeInMainWorld('electronAPI', {

    validarLogin: (email, password) => 
        ipcRenderer.invoke('login-validar', { email, password }),
    generarHash: (password) => ipcRenderer.invoke('generar-hash', { password }),
    openFileDialog: () => ipcRenderer.send('open-file-dialog'),
    generatePdfs: (filePath) => ipcRenderer.send('generate-pdfs', filePath),
    
    // ← ERP Y COMPLEMENTOS 
    cargarDatosERP: (sucursal, fechaI, fechaF) => ipcRenderer.invoke('cargar-datos-erp', { sucursal, fechaCargo1: fechaI, fechaCargo2:fechaF }),
    guardarComplementoEpisodio: (datos) => ipcRenderer.invoke('guardar-complemento-episodio', datos),
    
    guardarUrgencias: (datos) => ipcRenderer.invoke('guardar-urgencias', datos),

    guardarHospi: (datos) => ipcRenderer.invoke('guardar-hospi', datos),

    guardarQX: (datos) => ipcRenderer.invoke('guardar-qx', datos),

    validarComplemento: (datos) => ipcRenderer.invoke('validar-complemento', datos),
    cargarSucursales: (idUsuario) => ipcRenderer.invoke('cargar-Sucursales', idUsuario),
    cargarPisoSectores: (sucursal) => ipcRenderer.invoke('cargar-piso-sectores', sucursal),
    cargarQuirofanoSucursal: (sucursal) => ipcRenderer.invoke('cargar-quirofano', sucursal),
    cargarSalas: (sucursal) => ipcRenderer.invoke('cargar-salas', sucursal),
    cargarDiagnosticos: () => ipcRenderer.invoke('cargar-diagnosticos'),
    cargarMedicos: (sucursal) => ipcRenderer.invoke('cargar-medicos', sucursal),
    cargarProcedimientos: () => ipcRenderer.invoke('cargar-procedimientos'),

    loginSendOtp: (email) => ipcRenderer.invoke('login-send-otp', email),
    loginVerifyOtp: (data) => ipcRenderer.invoke('login-verify-otp', data),
    testSmtp: () => ipcRenderer.invoke('test-smtp'),

});
