/**
 * PDF de uma entrega: um cartão de uma página com a mensagem e um botão para a página da entrega.
 *
 * SEGURANÇA: recebe SOMENTE `DeliveryPdfData` (src/lib/deliveries.ts), montado a partir da visão pública. O único
 * endereço do documento é o da página `/entrega/<token>` — nenhum link direto para arquivo ou pasta —, então o
 * que foi enviado deixa de funcionar quando a página é revogada ou vence. Não importe nada do banco aqui.
 */
import { Document, Link, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatDateLong } from "@/lib/dates";
import type { DeliveryPdfData } from "@/lib/deliveries";
// importar o documento da proposta também registra a fonte Montserrat
import { C, LogoSvg, RichText, ViewfinderCorners } from "@/server/proposals/pdf/document";

const s = StyleSheet.create({
  page: { fontFamily: "Montserrat", fontSize: 10.5, lineHeight: 1.55, color: C.grafite, backgroundColor: C.offwhite },
  top: { backgroundColor: C.roxo, color: C.branco, paddingHorizontal: 64, paddingTop: 70, paddingBottom: 44 },
  eyebrow: { fontSize: 9.5, fontWeight: 600, letterSpacing: 2.2, color: C.lavanda, textTransform: "uppercase", marginTop: 44 },
  greeting: { fontSize: 15, fontWeight: 600, color: C.lima, marginTop: 12 },
  title: { fontSize: 34, fontWeight: 900, lineHeight: 1.05, letterSpacing: -1.1, marginTop: 6 },
  button: { alignSelf: "flex-start", backgroundColor: C.lima, color: C.grafite, fontSize: 13, fontWeight: 800, paddingVertical: 13, paddingHorizontal: 26, marginTop: 28, textDecoration: "none" },
  address: { fontSize: 8.5, color: C.lavanda, marginTop: 12, textDecoration: "none" },
  body: { paddingHorizontal: 64, paddingTop: 34, paddingBottom: 60 },
  label: { fontSize: 8.5, fontWeight: 600, letterSpacing: 1.6, textTransform: "uppercase", color: C.roxo, marginBottom: 6 },
  block: { marginBottom: 16 },
  materials: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 18 },
  material: { fontSize: 9, fontWeight: 600, color: C.roxo, backgroundColor: C.lavandaClaro, paddingVertical: 4, paddingHorizontal: 9 },
  signature: { fontSize: 12, fontWeight: 700, marginTop: 4 },
  note: { fontSize: 8.5, color: C.cinza, marginTop: 22, borderTopWidth: 0.75, borderTopColor: C.areia, paddingTop: 10 },
});

export function DeliveryDocument({ delivery, brandName }: { delivery: DeliveryPdfData; brandName: string }) {
  const title = delivery.title || "Sua entrega está pronta";
  return (
    <Document title={title} author={brandName} creator={brandName} producer={brandName} language="pt-BR">
      <Page size="A4" style={s.page}>
        <View style={s.top}>
          <ViewfinderCorners inset={24} size={40} color={C.lavanda} />
          <LogoSvg variant="assinatura" width={132} letters={C.branco} accent={C.lima} text={C.branco} frame={C.lavanda} />
          <Text style={s.eyebrow}>Entrega</Text>
          {delivery.greeting ? <Text style={s.greeting}>{delivery.greeting}</Text> : null}
          <Text style={s.title}>{title}</Text>
          <Link src={delivery.url} style={s.button}>
            Abrir a entrega
          </Link>
          <Link src={delivery.url} style={s.address}>
            {delivery.url.replace(/^https?:\/\//, "")}
          </Link>
        </View>
        <View style={s.body}>
          {delivery.materials.length ? (
            <>
              <Text style={s.label}>O que está na página</Text>
              <View style={s.materials}>
                {delivery.materials.map((material, index) => (
                  <Text key={index} style={s.material}>
                    {material}
                  </Text>
                ))}
              </View>
            </>
          ) : null}
          {delivery.blocks.map((block, index) => (
            <View key={index} style={s.block}>
              {block.title ? <Text style={s.label}>{block.title}</Text> : null}
              <RichText>{block.text}</RichText>
            </View>
          ))}
          {delivery.signature ? <Text style={s.signature}>{delivery.signature}</Text> : null}
          <Text style={s.note}>
            {delivery.expiresAt ? `A página fica disponível até ${formatDateLong(delivery.expiresAt)}. ` : ""}
            Os arquivos e os links ficam na página da entrega: toque no botão acima para abrir.
          </Text>
        </View>
      </Page>
    </Document>
  );
}
