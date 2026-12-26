import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.InputStream;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import javax.xml.XMLConstants;
import javax.xml.transform.stream.StreamSource;
import javax.xml.validation.Schema;
import javax.xml.validation.SchemaFactory;
import javax.xml.validation.Validator;
import org.w3c.dom.ls.LSInput;
import org.w3c.dom.ls.LSResourceResolver;
import org.xml.sax.ErrorHandler;
import org.xml.sax.SAXException;
import org.xml.sax.SAXParseException;

/**
 * Offline XSD validator for official OASIS LegalRuleML v1.0 schemas.
 * Usage:
 *   java ValidateLrml.java <schema.xsd> <xmlFile1> [xmlFile2 ...]
 *
 * Uses an LSResourceResolver only to satisfy external W3C namespace imports
 * (xml.xsd cached locally, XMLSchema-datatypes stub) without modifying the
 * official OASIS XSD files.
 */
public class ValidateLrml {
  private static final String DATATYPES_STUB =
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>"
          + "<xs:schema xmlns:xs=\"http://www.w3.org/2001/XMLSchema\""
          + " targetNamespace=\"http://www.w3.org/2001/XMLSchema-datatypes\"/>";

  private static class SimpleLSInput implements LSInput {
    private final String publicId;
    private final String systemId;
    private final String baseURI;
    private final InputStream byteStream;

    SimpleLSInput(String publicId, String systemId, String baseURI, InputStream byteStream) {
      this.publicId = publicId;
      this.systemId = systemId;
      this.baseURI = baseURI;
      this.byteStream = byteStream;
    }

    @Override
    public Reader getCharacterStream() {
      return null;
    }

    @Override
    public void setCharacterStream(Reader characterStream) {}

    @Override
    public InputStream getByteStream() {
      return byteStream;
    }

    @Override
    public void setByteStream(InputStream byteStream) {}

    @Override
    public String getStringData() {
      return null;
    }

    @Override
    public void setStringData(String stringData) {}

    @Override
    public String getSystemId() {
      return systemId;
    }

    @Override
    public void setSystemId(String systemId) {}

    @Override
    public String getPublicId() {
      return publicId;
    }

    @Override
    public void setPublicId(String publicId) {}

    @Override
    public String getBaseURI() {
      return baseURI;
    }

    @Override
    public void setBaseURI(String baseURI) {}

    @Override
    public String getEncoding() {
      return "UTF-8";
    }

    @Override
    public void setEncoding(String encoding) {}

    @Override
    public boolean getCertifiedText() {
      return false;
    }

    @Override
    public void setCertifiedText(boolean certifiedText) {}
  }

  public static void main(String[] args) throws Exception {
    if (args.length < 2) {
      System.err.println("Usage: java ValidateLrml.java <schema.xsd> <xml1> [xml2 ...]");
      System.exit(2);
    }

    Path schemaPath = Path.of(args[0]).toAbsolutePath().normalize();
    Path xmlXsdPath = schemaPath.getParent().getParent().resolve("xml.xsd");

    SchemaFactory factory = SchemaFactory.newInstance(XMLConstants.W3C_XML_SCHEMA_NS_URI);
    factory.setResourceResolver(
        new LSResourceResolver() {
          @Override
          public LSInput resolveResource(
              String type,
              String namespaceURI,
              String publicId,
              String systemId,
              String baseURI) {
            try {
              if ("http://www.w3.org/XML/1998/namespace".equals(namespaceURI)
                  || (systemId != null && systemId.endsWith("/xml.xsd"))) {
                byte[] bytes = Files.readAllBytes(xmlXsdPath);
                return new SimpleLSInput(
                    publicId,
                    xmlXsdPath.toUri().toString(),
                    baseURI,
                    new ByteArrayInputStream(bytes));
              }
              if ("http://www.w3.org/2001/XMLSchema-datatypes".equals(namespaceURI)
                  || "http://www.w3.org/2001/XMLSchema-datatypes".equals(systemId)) {
                return new SimpleLSInput(
                    publicId,
                    systemId,
                    baseURI,
                    new ByteArrayInputStream(DATATYPES_STUB.getBytes(StandardCharsets.UTF_8)));
              }
            } catch (Exception e) {
              throw new RuntimeException(e);
            }
            return null;
          }
        });

    Schema schema = factory.newSchema(new StreamSource(schemaPath.toFile()));
    int failed = 0;

    for (int i = 1; i < args.length; i++) {
      String xmlArg = args[i];
      Validator validator = schema.newValidator();
      List<String> errors = new ArrayList<>();
      validator.setErrorHandler(
          new ErrorHandler() {
            @Override
            public void warning(SAXParseException e) {}

            @Override
            public void error(SAXParseException e) {
              errors.add("L" + e.getLineNumber() + ":" + e.getColumnNumber() + " " + e.getMessage());
            }

            @Override
            public void fatalError(SAXParseException e) throws SAXException {
              errors.add("FATAL L" + e.getLineNumber() + ":" + e.getColumnNumber() + " " + e.getMessage());
              throw e;
            }
          });
      try {
        validator.validate(new StreamSource(new File(xmlArg)));
      } catch (SAXException e) {
        if (errors.isEmpty()) {
          errors.add(e.getMessage());
        }
      }
      if (errors.isEmpty()) {
        System.out.println("OK\t" + xmlArg);
      } else {
        failed++;
        System.out.println("FAIL\t" + xmlArg + "\t" + String.join(" | ", errors.subList(0, Math.min(errors.size(), 5))));
      }
    }

    System.exit(failed == 0 ? 0 : 1);
  }
}
