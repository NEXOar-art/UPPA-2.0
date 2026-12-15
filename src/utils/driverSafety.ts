/**
 * Cálculo del Índice de Seguridad del Vehículo
 * Se determina a partir del cumplimiento de los ítems de confort, matriculación y seguridad
 * cargados por el prestador en el formulario de Habilitación de Chofer.
 */

export interface DriverSafetyInput {
  vehicleType: 'auto' | 'moto';
  serviceType?: 'auto' | 'moto' | 'delivery' | 'flete';
  esFlete?: boolean;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
  patente?: string;
  plate?: string;
  empresaAseguradora?: string;
  numeroPoliza?: string;
  asientos?: number;
  aireAcondicionado?: boolean;
  baul?: boolean;
  aceptaMascotas?: boolean;
  cascoExtra?: boolean;
  bolsoDelivery?: boolean;
  whatsapp?: string;
  comprobanteFileName?: string;
}

export function calculateDriverSafetyIndex(data: DriverSafetyInput): {
  percentage: number;
  dots: number;
  completedItems: string[];
  totalItemsCount: number;
} {
  const isFlete = Boolean(data.esFlete || data.serviceType === 'flete');
  const isAuto = data.vehicleType === 'auto';
  const hasPatente = Boolean((data.patente || data.plate || '').trim());
  const hasAseguradora = Boolean((data.empresaAseguradora || '').trim());
  const hasPoliza = Boolean((data.numeroPoliza || '').trim());
  const hasSeguro = hasAseguradora && hasPoliza;
  const hasWhatsapp = Boolean((data.whatsapp || '').trim());
  const completedItems: string[] = [];

  if (isFlete) {
    const totalItems = 6;
    if (hasPatente) completedItems.push('Patente registrada');
    if (hasAseguradora) completedItems.push(`Aseguradora ${data.empresaAseguradora!.trim()}`);
    if (hasPoliza) completedItems.push(`Póliza ${data.numeroPoliza!.trim()}`);
    if ((data.tipoVehiculoFlete || '').trim()) completedItems.push(`Vehículo: ${data.tipoVehiculoFlete!.trim()}`);
    if ((data.tiposCargaFlete || '').trim()) completedItems.push(`Carga: ${data.tiposCargaFlete!.trim()}`);
    if ((data.serviciosAdicionalesFlete || '').trim()) {
      completedItems.push(`Adicional: ${data.serviciosAdicionalesFlete!.trim()}`);
    }
    if (hasWhatsapp) completedItems.push('Contacto WhatsApp directo');

    const percentage = Math.min(100, Math.round((completedItems.length / (totalItems + 1)) * 100));
    const dots = Math.max(1, Math.min(4, Math.round((percentage / 100) * 4)));

    return {
      percentage,
      dots,
      completedItems,
      totalItemsCount: totalItems + 1,
    };
  }

  if (isAuto) {
    const totalItems = 7;
    if (hasPatente) completedItems.push('Patente registrada');
    if (hasSeguro) {
      completedItems.push(`Seguro ${data.empresaAseguradora!.trim()} (Póliza ${data.numeroPoliza!.trim()})`);
    }
    if ((data.asientos || 0) >= 1) completedItems.push(`${data.asientos || 4} asientos`);
    if (data.aireAcondicionado !== false) completedItems.push('Aire acondicionado');
    if (data.baul !== false) completedItems.push('Baúl disponible');
    if (data.aceptaMascotas) completedItems.push('Acepta mascotas');
    if (hasWhatsapp) completedItems.push('Contacto verificado');

    const percentage = Math.round((completedItems.length / totalItems) * 100);
    const dots = Math.max(1, Math.min(4, Math.round((percentage / 100) * 4)));

    return {
      percentage,
      dots,
      completedItems,
      totalItemsCount: totalItems,
    };
  } else {
    // Moto Taxi / Delivery
    if (data.bolsoDelivery || data.serviceType === 'delivery') {
      let percentage = 40; // Bolso/Mochila para delivery suma 40%
      completedItems.push('Bolso/Mochila para delivery (+40% · Servicio Delivery)');
      if (hasPatente) {
        percentage += 20;
        completedItems.push('Patente registrada (+20%)');
      }
      if (hasAseguradora) {
        percentage += 10;
        completedItems.push(`Aseguradora ${data.empresaAseguradora!.trim()} (+10%)`);
      }
      if (hasPoliza) {
        percentage += 10;
        completedItems.push(`Póliza ${data.numeroPoliza!.trim()} (+10%)`);
      }
      if (hasWhatsapp) {
        percentage += 20;
        completedItems.push('Contacto verificado (+20%)');
      }
      if (data.cascoExtra === true) completedItems.push('Casco extra para pasajero');
      if (data.baul === true) completedItems.push('Baúl / portaequipaje');

      percentage = Math.min(100, percentage);
      const dots = Math.max(1, Math.min(4, Math.round((percentage / 100) * 4)));

      return {
        percentage,
        dots,
        completedItems,
        totalItemsCount: 5,
      };
    }

    let percentage = 0;
    if (hasPatente) {
      percentage += 20;
      completedItems.push('Patente registrada');
    }
    if (hasAseguradora && hasPoliza) {
      percentage += 20;
      completedItems.push(`Seguro ${data.empresaAseguradora!.trim()} (Póliza ${data.numeroPoliza!.trim()})`);
    } else if (hasAseguradora) {
      percentage += 10;
      completedItems.push(`Aseguradora ${data.empresaAseguradora!.trim()}`);
    } else if (hasPoliza) {
      percentage += 10;
      completedItems.push(`Póliza ${data.numeroPoliza!.trim()}`);
    }
    if (data.cascoExtra !== false) {
      percentage += 20;
      completedItems.push('Casco extra para pasajero');
    }
    if (data.baul !== false) {
      percentage += 20;
      completedItems.push('Baúl / portaequipaje');
    }
    if (hasWhatsapp) {
      percentage += 20;
      completedItems.push('Contacto verificado');
    }

    percentage = Math.min(100, percentage);
    const dots = Math.max(1, Math.min(4, Math.round((percentage / 100) * 4)));

    return {
      percentage,
      dots,
      completedItems,
      totalItemsCount: 5,
    };
  }
}
