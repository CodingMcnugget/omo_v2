// audio-processor.js

class AudioProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        // 目标采样率
        this.targetSampleRate = 16000;
        // 从主线程获取原始采样率
        this.sourceSampleRate = options.processorOptions.sampleRate;
        // 用于重采样的缓冲区
        this.resampleBuffer = new Float32Array(0);
    }

    process(inputs, outputs, parameters) {
        const input = inputs[0];
        if (input.length === 0) {
            return true;
        }

        // 目前只处理单声道
        const pcmData = input[0];
        
        // 将新数据附加到重采样缓冲区
        const newBuffer = new Float32Array(this.resampleBuffer.length + pcmData.length);
        newBuffer.set(this.resampleBuffer);
        newBuffer.set(pcmData, this.resampleBuffer.length);
        this.resampleBuffer = newBuffer;

        const ratio = this.sourceSampleRate / this.targetSampleRate;
        const outputLength = Math.floor(this.resampleBuffer.length / ratio);
        if (outputLength === 0) {
            return true;
        }
        
        const outputData = new Int16Array(outputLength);
        let outputIndex = 0;
        let bufferIndex = 0;

        while(bufferIndex < outputLength * ratio) {
            // 简单的取样，可以通过线性插值等方式优化
            const next_pos = Math.round((outputIndex + 1) * ratio);
            let sum = 0;
            for(let i=Math.round(outputIndex*ratio); i<next_pos && i < this.resampleBuffer.length; i++) {
                sum += this.resampleBuffer[i];
            }
            const avg = sum / (next_pos - Math.round(outputIndex * ratio));
            
            // 将 Float32 (-1.0 to 1.0) 转换为 Int16 (-32768 to 32767)
            const s = Math.max(-1, Math.min(1, avg));
            outputData[outputIndex] = s < 0 ? s * 0x8000 : s * 0x7FFF;
            outputIndex++;
            bufferIndex = next_pos;
        }

        // 将处理好的PCM数据发送回主线程
        if (outputData.length > 0) {
            this.port.postMessage(outputData.buffer);
        }
        
        // 保留剩余的缓冲区数据
        this.resampleBuffer = this.resampleBuffer.slice(Math.floor(outputLength*ratio));

        return true;
    }
}

registerProcessor('audio-processor', AudioProcessor);