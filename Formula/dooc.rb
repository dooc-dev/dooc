class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.49"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.49/dooc-darwin-arm64.tar.gz"
      sha256 "1af393f6e85bd08fa6a6efa57f1627f8b78f1393cf169928782a7fbb261e2875"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.49/dooc-darwin-x64.tar.gz"
      sha256 "2cd9339b303a5d1dae146c50d39fe45119c77d267b4d983b331cea57ade85608"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.49/dooc-linux-arm64.tar.gz"
      sha256 "29df88bab13a544dd39e581453284613e3bddc71d082a2af807b18680ccf9686"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.49/dooc-linux-x64.tar.gz"
      sha256 "0cf5426e1314e7db6ea4686a1bdeb7606283840adc0ee1ab9443824b5f71e589"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
