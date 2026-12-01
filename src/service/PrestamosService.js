const prestamosUrl =
	import.meta.env.VITE_PRESTAMOS_URL ??
	"http://localhost:3005/PrestamosBiblioTK";

async function requestPrestamos(path, options, fallbackMessage) {
	let response;

	try {
		response = await fetch(`${prestamosUrl}${path}`, {
			credentials: "include",
			cache: "no-store",
			...options,
		});
	} catch {
		throw new Error("No se pudo conectar con el servicio de préstamos.");
	}

	const data = await response.json().catch(() => ({}));

	if (!response.ok) {
		const error = new Error(
			response.status === 401
				? "Tu sesión terminó. Inicia sesión de nuevo para continuar."
				: (data.message ?? fallbackMessage),
		);
		error.status = response.status;
		// Nombre del campo con problema, cuando el backend lo indica
		error.field = data.campo;
		throw error;
	}

	return data;
}

// Deja la solicitud (estado SOLICITADO): el libro se recoge cuando un bibliotecario la apruebe.
// Devuelve { prestamo, recogida }: recogida es el lugar donde se retira el libro físico
export async function createPrestamo(materialId) {
	return requestPrestamos(
		"/Prestamos",
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ materialId }),
		},
		"No se pudo enviar la solicitud.",
	);
}

// GraphQL (POST /PrestamosBiblioTK/graphql): una sola petición trae los préstamos, la portada de
// cada material y las reglas. Antes eran GET /Prestamos/mios más el catálogo entero para las portadas
const consultaMisPrestamos = /* GraphQL */ `
	query MisPrestamos {
		misPrestamos {
			id
			prestamoId
			estado
			fechaSolicitud
			fechaRespuesta
			fechaPrestamo
			fechaDevolucionEsperada
			fechaDevolucionReal
			fechaCancelacion
			observaciones
			material {
				id
				titulo
				autor
				imagenUrl
				imagenLocal
			}
		}
		reglasPrestamo {
			recogida
			maximo
			dias
		}
	}
`;

async function consultarGraphQL(query, variables, fallbackMessage) {
	const data = await requestPrestamos(
		"/graphql",
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ query, variables }),
		},
		fallbackMessage,
	);

	// GraphQL responde 200 aunque un campo falle: los errores vienen en "errors"
	if (data.errors?.length) {
		const error = new Error(data.errors[0].message ?? fallbackMessage);
		error.status = data.errors[0].extensions?.http?.status;
		throw error;
	}

	return data.data;
}

// Los ID de GraphQL llegan como texto: se pasan a número para que coincidan con los de REST
// (cancelar devuelve el préstamo por REST)
function comoNumero(id) {
	return id == null ? null : Number(id);
}

// Devuelve { prestamos, recogida, maximo, dias }, con la misma forma plana de antes
// (materialTitulo, materialAutor…) más `material`, que trae la portada
export async function listMisPrestamos() {
	const { misPrestamos, reglasPrestamo } = await consultarGraphQL(
		consultaMisPrestamos,
		{},
		"No se pudieron obtener tus préstamos.",
	);

	return {
		...reglasPrestamo,
		prestamos: misPrestamos.map(({ material, ...prestamo }) => ({
			...prestamo,
			id: comoNumero(prestamo.id),
			prestamoId: comoNumero(prestamo.prestamoId),
			materialId: comoNumero(material.id),
			materialTitulo: material.titulo,
			materialAutor: material.autor,
			material,
		})),
	};
}

// Solo solicitudes (SOLICITADO) y préstamos ACTIVO del propio lector; devuelve el préstamo cancelado
export async function cancelMiPrestamo(prestamoId) {
	const data = await requestPrestamos(
		`/Prestamos/mios/${prestamoId}/cancelacion`,
		{ method: "PUT" },
		"No se pudo cancelar el préstamo.",
	);
	return data.prestamo;
}
